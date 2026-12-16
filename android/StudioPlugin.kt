package io.voicecoach.voicelink

import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Handler
import android.os.Looper
import java.util.concurrent.atomic.AtomicBoolean
import android.Manifest
import android.app.Activity
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaPlayer
import android.media.MediaRecorder
import android.os.Build
import androidx.appcompat.app.AppCompatActivity
import androidx.activity.result.ActivityResult
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import com.journeyapps.barcodescanner.ScanOptions
import java.io.File
import kotlin.concurrent.thread

private const val LAN = "android.permission.ACCESS_LOCAL_NETWORK"

@TauriPlugin(permissions = [
    Permission(strings = [Manifest.permission.RECORD_AUDIO], alias = "microphone"),
    Permission(strings = [LAN], alias = "lan")
])
class StudioPlugin(private val host: Activity) : Plugin(host) {
    @Volatile private var reader: Thread? = null
    private var player: MediaPlayer? = null
    @Volatile private var running = false
    @Volatile private var failure: String? = null
    @Volatile private var amplitude = 0

    @Command
    fun meter(invoke: Invoke) {
        invoke.resolve(JSObject().apply { put("peak", amplitude) })
    }

    private val raw get() = File(host.cacheDir, "voice.pcm")
    private val rate = 48000

    // Discovery returns a candidate only. Rust checks its address and pinned TLS identity.
    @Suppress("DEPRECATION")
    @Command
    fun discover(invoke: Invoke) {
        val expected = invoke.getArgs().getString("service")
        val manager = host.getSystemService(android.content.Context.NSD_SERVICE) as NsdManager
        val handler = Handler(Looper.getMainLooper())
        val done = AtomicBoolean()
        val resolving = AtomicBoolean()
        lateinit var listener: NsdManager.DiscoveryListener
        fun finish(address: String? = null) {
            if (!done.compareAndSet(false, true)) return
            runCatching { manager.stopServiceDiscovery(listener) }
            invoke.resolve(JSObject().apply { put("host", address ?: "") })
        }
        listener = object : NsdManager.DiscoveryListener {
            override fun onDiscoveryStarted(type: String) {}
            override fun onDiscoveryStopped(type: String) { finish() }
            override fun onServiceLost(info: NsdServiceInfo) {}
            override fun onStartDiscoveryFailed(type: String, code: Int) { finish() }
            override fun onStopDiscoveryFailed(type: String, code: Int) { finish() }
            override fun onServiceFound(info: NsdServiceInfo) {
                if (info.serviceName != expected || done.get() || !resolving.compareAndSet(false,true)) return
                runCatching {
                    manager.resolveService(info, object : NsdManager.ResolveListener {
                        override fun onResolveFailed(service: NsdServiceInfo, code: Int) { resolving.set(false) }
                        override fun onServiceResolved(service: NsdServiceInfo) {
                            if (service.port != 18773 || service.serviceName != expected) return
                            val address = if (Build.VERSION.SDK_INT >= 34) {
                                service.hostAddresses.firstOrNull { it is java.net.Inet4Address }
                            } else service.host
                            finish(address?.hostAddress)
                        }
                    })
                }.onFailure { finish() }
            }
        }
        handler.postDelayed({ finish() }, 3200)
        runCatching {
            manager.discoverServices("_voicelink._tcp.", NsdManager.PROTOCOL_DNS_SD, listener)
        }.onFailure { finish() }
    }

    @Command
    fun network(invoke: Invoke) {
        if (Build.VERSION.SDK_INT >= 37 &&
            host.checkSelfPermission(LAN) != PackageManager.PERMISSION_GRANTED) {
            requestPermissionForAlias("lan", invoke, "networkAllowed")
        } else invoke.resolve()
    }

    @PermissionCallback
    fun networkAllowed(invoke: Invoke) {
        if (host.checkSelfPermission(LAN) == PackageManager.PERMISSION_GRANTED) invoke.resolve()
        else invoke.reject("局域网访问未授权，请允许访问附近网络设备")
    }

    @Command
    fun start(invoke: Invoke) {
        if (host.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissionForAlias("microphone", invoke, "allowed")
        } else allowed(invoke)
    }

    @PermissionCallback
    fun allowed(invoke: Invoke) {
        if (host.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            invoke.reject("没有录音权限，请在系统设置中允许麦克风")
            return
        }
        if (reader != null) { invoke.reject("请先结束上一段录音"); return }
        player?.release()
        player = null
        val mono = AudioFormat.CHANNEL_IN_MONO
        val pcm = AudioFormat.ENCODING_PCM_16BIT
        val block = maxOf(AudioRecord.getMinBufferSize(rate, mono, pcm), 4096)
        val mic = try {
            AudioRecord(MediaRecorder.AudioSource.MIC, rate, mono, pcm, block * 2)
        } catch (e: Exception) { invoke.reject("此设备无法初始化 48 kHz 输入"); return }
        try {
            mic.startRecording()
            check(mic.recordingState == AudioRecord.RECORDSTATE_RECORDING)
        } catch (e: Exception) {
            mic.release()
            invoke.reject("麦克风不可用或被占用")
            return
        }
        failure = null
        amplitude = 0
        running = true
        reader = thread(name = "voice-pcm") {
            try {
                val data = ByteArray(block)
                raw.outputStream().use { out ->
                    var left = rate * 2 * 30
                    while (running && left > 0) {
                        val n = mic.read(data, 0, minOf(block, left))
                        check(n > 0)
                        var high = 0
                        for (i in 1 until n step 2) {
                            val sample = (data[i].toInt() shl 8) or (data[i - 1].toInt() and 255)
                            high = maxOf(high, kotlin.math.abs(sample))
                        }
                        amplitude = high
                        out.write(data, 0, n)
                        left -= n
                    }
                }
            } catch (e: Exception) {
                failure = "采集被中断，请重录"
            } finally {
                running = false
                mic.release()
            }
        }
        invoke.resolve(JSObject().apply { put("rate", rate) })
    }

    @Command
    fun finish(invoke: Invoke) {
        val previous = reader ?: return invoke.reject("没有进行中的录音")
        running = false
        thread {
            previous.join(2500)
            if (previous.isAlive) { invoke.reject("麦克风关闭超时，请重试"); return@thread }
            reader = null
            val err = failure
            if (err != null) invoke.reject(err)
            else invoke.resolve(JSObject().apply { put("path", raw.absolutePath) })
        }
    }

    @Command
    fun play(invoke: Invoke) {
        player?.release()
        val next = MediaPlayer()
        player = next
        try {
            next.setDataSource(File(host.cacheDir, "voice.wav").absolutePath)
            next.prepare()
            next.start()
            invoke.resolve()
        } catch (e: Exception) { invoke.reject("回放失败，请重新录音") }
    }

    @Command
    fun scan(invoke: Invoke) {
        val intent = ScanOptions().setDesiredBarcodeFormats(ScanOptions.QR_CODE)
            .setPrompt("请竖持手机，扫描电脑的配对码").setBeepEnabled(true)
            .setOrientationLocked(false).createScanIntent(host)
        startActivityForResult(invoke, intent, "scanned")
    }

    @ActivityCallback
    fun scanned(invoke: Invoke, result: ActivityResult) {
        val text = result.data?.getStringExtra("SCAN_RESULT")
        if (text.isNullOrBlank()) invoke.reject("已取消扫码")
        else invoke.resolve(JSObject().apply { put("text", text) })
    }

    override fun onStop(activity: AppCompatActivity) {
        running = false
        player?.release()
        player = null
    }
}
