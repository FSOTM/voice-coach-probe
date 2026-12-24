//! Native boundary for one active lesson view. No paths, invoke bridge, or raw
//! audio enter it. The courseware can only suggest an answer, never send it.
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::{Duration, Instant};
use voicelink_studio::Res;

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Track {
    slot: String,
    duration: f64,
    wave: Vec<u8>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Document {
    source: String,
    state: Value,
    tracks: Vec<Track>,
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
enum Signal {
    Alive,
    Ready,
    Failed,
    Play { slot: String, start: f64, end: f64 },
    Stop,
    Answer { text: String },
    Save { state: Value },
}
fn valid_state(state: &Value) -> bool {
    (state.is_object() || state.is_null()) && state.to_string().len() <= 4096
}
impl Document {
    fn html(&self) -> Res<String> {
        if self.source.trim().is_empty()
            || self.source.len() > 64 * 1024
            || !valid_state(&self.state)
            || self.tracks.len() > 2
            || self.tracks.iter().enumerate().any(|(i, t)| {
                !matches!(t.slot.as_str(), "A" | "B")
                    || self.tracks[..i].iter().any(|s| s.slot == t.slot)
                    || !(0.01..=120.01).contains(&t.duration)
                    || t.wave.len() > 256
            })
        {
            return Err("课件或试听范围无效，请让老师修改。".into());
        }
        let encoded = STANDARD.encode(serde_json::to_vec(self).map_err(voicelink_studio::err)?);
        Ok(include_str!("../board.html").replace("BOARD_BASE64", &encoded))
    }
}

struct Inbox {
    tracks: Vec<Track>,
    events: Vec<Signal>,
    beat: Instant,
    created: Instant,
    last_visible_poll: Option<Instant>,
    ready: bool,
}

impl Inbox {
    fn new(tracks: Vec<Track>) -> Self {
        Self {
            tracks,
            events: vec![],
            beat: Instant::now(),
            created: Instant::now(),
            last_visible_poll: Some(Instant::now()),
            ready: false,
        }
    }

    fn push(&mut self, origin: &str, data: &str) {
        if origin != "about:blank" || data.len() > 8192 {
            return;
        }
        let Ok(event) = serde_json::from_str::<Signal>(data) else {
            return;
        };
        match &event {
            Signal::Alive => {
                self.beat = Instant::now();
                return;
            }
            Signal::Ready if self.ready => return,
            Signal::Ready => self.ready = true,
            Signal::Failed => {}
            _ if !self.ready => return,
            Signal::Play { slot, start, end }
                if !self.tracks.iter().any(|t| {
                    t.slot == *slot && *start >= 0. && start < end && *end <= t.duration
                }) =>
            {
                return
            }
            Signal::Answer { text } if text.trim().is_empty() || text.chars().count() > 600 => {
                return
            }
            Signal::Save { state } if !valid_state(state) => return,
            _ => {}
        }
        if self.events.len() < 32 {
            self.events.push(event);
        }
    }
    fn drain(&mut self, visible: bool) -> Res<Value> {
        // Timers may be suspended in the tray, during sleep or under a dialog.
        // Give a resumed renderer a full interval to report its next heartbeat.
        let now = Instant::now();
        if !visible
            || self
                .last_visible_poll
                .is_none_or(|t| t.elapsed() > Duration::from_secs(3))
        {
            self.created = now;
            self.beat = now;
            self.events
                .retain(|event| !matches!(event, Signal::Play { .. } | Signal::Answer { .. }));
        }
        self.last_visible_poll = visible.then_some(now);
        if self.beat.elapsed() > Duration::from_secs(8)
            || (!self.ready && self.created.elapsed() > Duration::from_secs(12))
        {
            return Err("课件没有响应，已单独关闭。可以重新运行或继续对话。".into());
        }
        Ok(serde_json::json!(std::mem::take(&mut self.events)))
    }
}

#[cfg(windows)]
pub mod native {
    use super::*;
    use std::{cell::RefCell, path::PathBuf, rc::Rc};
    use tauri::{Manager, WebviewWindow};
    use voicelink_studio::err;
    use webview2_com::{
        Microsoft::Web::WebView2::Win32::COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
        NavigationStartingEventHandler, WebResourceRequestedEventHandler,
    };
    use windows_core::{w, PWSTR};
    use wry::{WebContext, WebView, WebViewBuilder, WebViewBuilderExtWindows, WebViewExtWindows};

    #[derive(Deserialize, Clone, Copy, PartialEq)]
    #[serde(deny_unknown_fields)]
    pub struct Bounds {
        x: i32,
        y: i32,
        width: u32,
        height: u32,
    }
    impl Bounds {
        fn rect(self, window: &WebviewWindow) -> Res<Option<wry::Rect>> {
            let size = window.inner_size().map_err(err)?;
            if self.x < 0
                || self.y < 0
                || self.width < 8
                || self.height < 8
                || (self.x as u32).saturating_add(self.width) > size.width.saturating_add(2)
                || (self.y as u32).saturating_add(self.height) > size.height.saturating_add(2)
            {
                return Ok(None);
            }
            Ok(Some(wry::Rect {
                position: wry::dpi::PhysicalPosition::new(self.x, self.y).into(),
                size: wry::dpi::PhysicalSize::new(self.width, self.height).into(),
            }))
        }
    }

    #[derive(Deserialize)]
    #[serde(tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
    pub enum Command {
        Open { bounds: Bounds, document: Document },
        Poll { bounds: Option<Bounds> },
        Close,
    }
    struct Panel {
        token: String,
        bounds: Option<Bounds>,
        view: WebView,
        inbox: Rc<RefCell<Inbox>>,
    }
    impl Panel {
        fn poll(&mut self, window: &WebviewWindow, bounds: Option<Bounds>) -> Res<Value> {
            if bounds != self.bounds {
                // A resize can overtake the DOM measurement in transit. Hide the
                // stale rectangle and wait for the next layout, keeping the view.
                let rect = bounds.map(|b| b.rect(window)).transpose()?.flatten();
                if let Some(next) = rect {
                    self.view.set_bounds(next).map_err(err)?;
                }
                self.view.set_visible(rect.is_some()).map_err(err)?;
                self.bounds = rect.and(bounds);
            }
            self.inbox.borrow_mut().drain(self.bounds.is_some())
        }
    }
    thread_local! {static PANEL:RefCell<Option<Panel>> = const {RefCell::new(None)};}

    fn restrict(view: &WebView) -> windows_core::Result<()> {
        let core = view.webview();
        let env = view.environment();
        // SAFETY: run on the creating UI thread. COM owns registered callbacks;
        // the environment stays alive in the resource handler until view teardown.
        unsafe {
            let settings = core.Settings()?;
            settings.SetAreHostObjectsAllowed(false)?;
            settings.SetAreDefaultScriptDialogsEnabled(false)?;
            settings.SetIsStatusBarEnabled(false)?;
            settings.SetIsBuiltInErrorPageEnabled(false)?;
            let mut token = 0;
            core.add_FrameNavigationStarting(
                &NavigationStartingEventHandler::create(Box::new(|_, args| {
                    if let Some(a) = args {
                        let mut uri = PWSTR::null();
                        a.Uri(&mut uri)?;
                        let url = webview2_com::take_pwstr(uri);
                        a.SetCancel(!matches!(url.as_str(), "about:srcdoc" | "about:blank"))?;
                    }
                    Ok(())
                })),
                &mut token,
            )?;
            core.AddWebResourceRequestedFilter(w!("*"), COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL)?;
            core.add_WebResourceRequested(
                &WebResourceRequestedEventHandler::create(Box::new(move |_, args| {
                    if let Some(a) = args {
                        let deny =
                            env.CreateWebResourceResponse(None, 403, w!("Offline"), w!(""))?;
                        a.SetResponse(&deny)?;
                    }
                    Ok(())
                })),
                &mut token,
            )?;
        }
        Ok(())
    }

    fn create(
        window: &WebviewWindow,
        dir: PathBuf,
        token: String,
        bounds: Bounds,
        doc: Document,
    ) -> Res<Panel> {
        let html = doc.html()?;
        // WebView2 reports NavigateToString as a data URL while starting and
        // as about:blank when the document posts a message. Allow only our document.
        let initial = format!(
            "data:text/html;charset=utf-8;base64,{}",
            STANDARD.encode(&html)
        );
        let started = std::cell::Cell::new(false);
        let inbox = Rc::new(RefCell::new(Inbox::new(doc.tracks)));
        let handler = inbox.clone();
        let mut context = WebContext::new(Some(dir));
        // A different WebView2 data directory keeps the renderer independent of
        // the main Tauri page, including when a lesson never yields the JS thread.
        let offline = concat!(
            "--disable-background-networking --host-resolver-rules=\"MAP * ~NOTFOUND\" ",
            "--proxy-server=127.0.0.1:1 --proxy-bypass-list=<-loopback> ",
            "--force-webrtc-ip-handling-policy=disable_non_proxied_udp"
        );
        let rect = bounds.rect(window)?;
        let view = WebViewBuilder::new_with_web_context(&mut context)
            .with_incognito(true)
            .with_devtools(false)
            .with_clipboard(false)
            .with_additional_browser_args(offline)
            .with_focused(false)
            .with_hotkeys_zoom(false)
            .with_default_context_menus(false)
            .with_browser_accelerator_keys(false)
            .with_visible(rect.is_some())
            .with_bounds(rect.unwrap_or_default())
            .with_permission_handler(|_| wry::PermissionResponse::Deny)
            .with_navigation_handler(move |url| !started.replace(true) && url == initial)
            .with_download_started_handler(|_, _| false)
            .with_new_window_req_handler(|_, _| wry::NewWindowResponse::Deny)
            .with_drag_drop_handler(|_| true)
            .with_ipc_handler(move |req| {
                handler
                    .borrow_mut()
                    .push(&req.uri().to_string(), req.body());
            })
            .build_as_child(window)
            .map_err(err)?;
        restrict(&view).map_err(err)?;
        view.load_html(&html).map_err(err)?;
        Ok(Panel {
            token,
            bounds: rect.map(|_| bounds),
            view,
            inbox,
        })
    }

    fn handle(window: &WebviewWindow, token: String, action: Command) -> Res<Value> {
        if window.label() != "main" || token.len() != 36 {
            return Err("无效课件".into());
        }
        if let Command::Open { bounds, document } = action {
            let dir = window
                .state::<crate::windows::Studio>()
                .root
                .join("lesson-view");
            drop(PANEL.take());
            let panel = create(window, dir, token, bounds, document)?;
            PANEL.set(Some(panel));
            return Ok(Value::Null);
        }
        PANEL.with(|slot| {
            let mut holder = slot.borrow_mut();
            let Some(p) = holder.as_mut().filter(|p| p.token == token) else {
                return Err("课件已关闭".into());
            };
            if let Command::Poll { bounds } = action {
                let messages = p.poll(window, bounds);
                if messages.is_err() {
                    *holder = None;
                }
                messages
            } else {
                *holder = None;
                Ok(Value::Null)
            }
        })
    }

    #[tauri::command]
    pub async fn courseware(window: WebviewWindow, token: String, action: Command) -> Res<Value> {
        let (tx, mut rx) = tauri::async_runtime::channel(1);
        let host = window.clone();
        window
            .run_on_main_thread(move || {
                let _ = tx.try_send(handle(&host, token, action));
            })
            .map_err(err)?;
        rx.recv()
            .await
            .ok_or_else(|| "无法打开互动课件".to_string())?
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn document() -> Document {
        Document {
            source: "<div>交互</div><script>VL.save({n:1})</script>".into(),
            state: json!({"value":"</script>"}),
            tracks: vec![Track {
                slot: "B".into(),
                duration: 1.,
                wave: vec![22, 80],
            }],
        }
    }
    #[test]
    fn opaque_document_has_no_literal_generated_code() {
        let d = document();
        let html = d.html().unwrap();
        assert!(!html.contains("BOARD_BASE64") && !html.contains("VL.save({n:1})"));
        assert!(html.contains("sandbox=\"allow-scripts\"") && !html.contains("allow-same-origin"));
        assert!(html.contains("default-src 'none'"));
        let mut d = document();
        d.tracks.push(Track {
            slot: "B".into(),
            duration: 1.,
            wave: vec![],
        });
        assert!(d.html().is_err());
        d.tracks.clear();
        d.state = json!({"large":"x".repeat(4096)});
        assert!(d.html().is_err());
        d.state = Value::Null;
        d.source = "x".repeat(65537);
        assert!(d.html().is_err());
    }
    #[test]
    fn messages_are_bounded_and_scoped_to_tracks() {
        let mut b = Inbox::new(document().tracks);
        let origin = "about:blank";
        let ok = r#"{"kind":"play","slot":"B","start":0.2,"end":0.5}"#;
        b.push(origin, ok);
        b.push("other", r#"{"kind":"ready"}"#);
        assert_eq!(b.drain(true).unwrap(), json!([]));
        b.push(origin, r#"{"kind":"ready"}"#);
        b.push(origin, r#"{"kind":"ready"}"#);
        for msg in [
            r#"{"kind":"play","slot":"A","start":0,"end":1}"#,
            r#"{"kind":"play","slot":"B","start":-1,"end":1}"#,
            r#"{"kind":"play","slot":"B","start":0,"end":2}"#,
            r#"{"kind":"play","slot":"B","start":0,"end":1,"file":"bad"}"#,
            r#"{"kind":"invoke"}"#,
            r#"{"kind":"save","state":"wrong type"}"#,
        ] {
            b.push(origin, msg);
        }
        b.push(origin, ok);
        let events = b.drain(true).unwrap();
        assert_eq!(events.as_array().unwrap().len(), 2);
        assert_eq!(events[1]["slot"], "B");
        for _ in 0..60 {
            b.push(origin, ok)
        }
        assert_eq!(b.drain(true).unwrap().as_array().unwrap().len(), 32);
        b.beat = Instant::now() - Duration::from_secs(9);
        assert!(b.drain(true).is_err());
    }

    #[test]
    fn suspended_panels_do_not_time_out_or_replay_stale_requests() {
        let mut inbox = Inbox::new(document().tracks);
        inbox.push("about:blank", r#"{"kind":"ready"}"#);
        inbox.drain(true).unwrap();
        let earlier = Instant::now() - Duration::from_secs(60);
        inbox.beat = earlier;
        inbox.push(
            "about:blank",
            r#"{"kind":"play","slot":"B","start":0,"end":1}"#,
        );
        assert_eq!(inbox.drain(false).unwrap(), json!([]));
        inbox.beat = earlier;
        inbox.drain(true).unwrap();
        inbox.beat = earlier;
        inbox.last_visible_poll = Some(earlier);
        inbox.push("about:blank", r#"{"kind":"answer","text":"old"}"#);
        assert_eq!(inbox.drain(true).unwrap(), json!([]));
        // Resume between two ticks. The last poll was newer than the last beat.
        inbox.beat = Instant::now() - Duration::from_millis(8250);
        inbox.last_visible_poll = Some(Instant::now() - Duration::from_millis(7500));
        inbox.push("about:blank", r#"{"kind":"answer","text":"old"}"#);
        assert_eq!(inbox.drain(true).unwrap(), json!([]));
        inbox.beat = earlier;
        assert!(inbox.drain(true).is_err());
    }
}
