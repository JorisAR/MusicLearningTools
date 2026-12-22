package io.github.jorisar.musicjar;

import android.content.Context;
import android.content.pm.PackageManager;
import android.media.midi.MidiDevice;
import android.media.midi.MidiDeviceInfo;
import android.media.midi.MidiManager;
import android.media.midi.MidiOutputPort;
import android.media.midi.MidiReceiver;
import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;

/** Reads MIDI keyboards, because Android's WebView has no Web MIDI. Every keyboard that is plugged in is used. */
@CapacitorPlugin(name = "MidiInput")
public class MidiInputPlugin extends Plugin {
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Map<Integer, String> names = new LinkedHashMap<>();
    private final Map<Integer, MidiDevice> open = new LinkedHashMap<>();
    private MidiManager midi;

    private final MidiManager.DeviceCallback changes = new MidiManager.DeviceCallback() {
        @Override
        public void onDeviceAdded(MidiDeviceInfo device) {
            connect(device);
        }

        @Override
        public void onDeviceRemoved(MidiDeviceInfo device) {
            names.remove(device.getId());
            close(open.remove(device.getId()));
            tell();
        }
    };

    @PluginMethod
    public void start(PluginCall call) {
        Context c = getContext();
        if (!c.getPackageManager().hasSystemFeature(PackageManager.FEATURE_MIDI)) {
            call.reject("This device can't use MIDI");
            return;
        }
        handler.post(() -> {
            if (midi == null) {
                midi = (MidiManager) c.getSystemService(Context.MIDI_SERVICE);
                midi.registerDeviceCallback(changes, handler);
                for (MidiDeviceInfo d : midi.getDevices()) connect(d);
            }
            call.resolve(list());
        });
    }

    private void connect(MidiDeviceInfo info) {
        // What a keyboard sends comes out of its output ports.
        if (info.getOutputPortCount() == 0 || names.containsKey(info.getId())) return;
        String name = info.getProperties().getString(MidiDeviceInfo.PROPERTY_NAME);
        names.put(info.getId(), name == null ? "MIDI keyboard" : name);
        midi.openDevice(info, (device) -> {
            if (device == null || !names.containsKey(info.getId())) { // in use elsewhere, or gone again
                names.remove(info.getId());
                close(device);
                tell();
                return;
            }
            open.put(info.getId(), device);
            for (int i = 0; i < info.getOutputPortCount(); i++) {
                MidiOutputPort port = device.openOutputPort(i);
                if (port != null) port.connect(new Receiver());
            }
        }, handler);
        tell();
    }

    private class Receiver extends MidiReceiver {
        @Override
        public void onSend(byte[] msg, int offset, int count, long timestamp) {
            StringBuilder s = new StringBuilder("{\"bytes\":[");
            for (int i = 0; i < count; i++) {
                if (i > 0) s.append(',');
                s.append(msg[offset + i] & 0xff);
            }
            if (count == 1 && (msg[offset] & 0xff) >= 0xf8) return; // clock and active sensing come all the time
            getBridge().triggerWindowJSEvent("midi-in", s.append("]}").toString());
        }
    }

    private JSObject list() {
        JSArray a = new JSArray();
        for (String n : names.values()) a.put(n);
        JSObject o = new JSObject();
        o.put("names", a);
        return o;
    }

    private void tell() {
        getBridge().triggerWindowJSEvent("midi-devices", list().toString());
    }

    private void close(MidiDevice d) {
        if (d == null) return;
        try {
            d.close();
        } catch (IOException ignored) { /* it was unplugged */ }
    }

    @Override
    protected void handleOnDestroy() {
        if (midi != null) midi.unregisterDeviceCallback(changes);
        for (MidiDevice d : open.values()) close(d);
        open.clear();
    }
}
