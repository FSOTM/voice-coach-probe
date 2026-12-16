use cpal::{
    traits::{DeviceTrait, HostTrait, StreamTrait},
    FromSample, Sample, SizedSample,
};
use std::sync::{mpsc, Arc, Mutex};
use std::time::Duration;
use voicelink_studio::{err, wav, Res};

type Shared = Arc<Mutex<Capture>>;
#[derive(Default)]
struct Capture {
    samples: Vec<i16>,
    rate: u32,
    peak: f32,
    error: Option<String>,
}
pub struct Recording {
    state: Shared,
    end: mpsc::Sender<()>,
}
impl Recording {
    pub fn meter(&self) -> (f32, f64) {
        let mut data = self.state.lock().unwrap();
        (
            std::mem::take(&mut data.peak),
            data.samples.len() as f64 / data.rate.max(1) as f64,
        )
    }
    pub fn finish(self) -> Res<Vec<u8>> {
        let _ = self.end.send(());
        let data = self.state.lock().map_err(err)?;
        if let Some(e) = &data.error {
            if data.samples.is_empty() {
                return Err(e.clone());
            }
        }
        wav(&data.samples, data.rate)
    }
}
pub fn devices() -> Res<Vec<String>> {
    Ok(cpal::default_host()
        .input_devices()
        .map_err(err)?
        .filter_map(|d| d.name().ok())
        .collect())
}
fn stream<T: Sample + SizedSample>(
    device: &cpal::Device,
    config: &cpal::StreamConfig,
    capture: &Shared,
) -> Res<cpal::Stream>
where
    i16: FromSample<T>,
{
    let shared = capture.clone();
    let failed = capture.clone();
    let channels = config.channels as usize;
    device
        .build_input_stream(
            config,
            move |buffer: &[T], _| {
                let Ok(mut state) = shared.lock() else { return };
                let cap = state.rate as usize * 120;
                for frame in buffer.chunks_exact(channels) {
                    if state.samples.len() >= cap {
                        break;
                    }
                    let sum: i64 = frame.iter().map(|x| i16::from_sample(*x) as i64).sum();
                    let val = (sum / channels as i64) as i16;
                    state.peak = state.peak.max(val.unsigned_abs() as f32 / 32768.);
                    state.samples.push(val);
                }
            },
            move |e| {
                if let Ok(mut x) = failed.lock() {
                    x.error = Some(e.to_string())
                }
            },
            None,
        )
        .map_err(err)
}
fn open(name: String, state: &Shared) -> Res<cpal::Stream> {
    let host = cpal::default_host();
    let device = if name.is_empty() {
        host.default_input_device()
    } else {
        host.input_devices()
            .map_err(err)?
            .find(|d| d.name().ok().as_ref() == Some(&name))
    }
    .ok_or("没有可用麦克风，请检查系统输入或远程桌面重定向")?;
    let format = device.default_input_config().map_err(err)?;
    let config = format.config();
    state.lock().unwrap().rate = config.sample_rate.0;
    let s = match format.sample_format() {
        cpal::SampleFormat::F32 => stream::<f32>(&device, &config, state),
        cpal::SampleFormat::I16 => stream::<i16>(&device, &config, state),
        cpal::SampleFormat::I32 => stream::<i32>(&device, &config, state),
        cpal::SampleFormat::U16 => stream::<u16>(&device, &config, state),
        _ => Err("麦克风采样格式不支持".into()),
    }?;
    s.play().map_err(err)?;
    Ok(s)
}
pub fn start(name: String) -> Res<Recording> {
    let (tx, rx) = mpsc::sync_channel(1);
    let (end, stop) = mpsc::channel();
    let state = Shared::default();
    let capture = state.clone();
    std::thread::spawn(move || match open(name, &capture) {
        Ok(_stream) => {
            let _ = tx.send(Ok(()));
            let _ = stop.recv_timeout(Duration::from_secs(122));
        }
        Err(e) => {
            let _ = tx.send(Err(e));
        }
    });
    rx.recv_timeout(Duration::from_secs(8)).map_err(err)??;
    Ok(Recording { state, end })
}
