package io.github.jorisar.musicjar;

import android.content.Intent;
import android.util.Log;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Tells Android what is playing, and passes on what is pressed on the lock screen or headset. */
@CapacitorPlugin(name = "MediaControls")
public class MediaControlsPlugin extends Plugin {
    private static MediaControlsPlugin active;

    @Override
    public void load() {
        active = this;
    }

    @Override
    protected void handleOnDestroy() {
        if (active == this) active = null;
        getContext().stopService(new Intent(getContext(), PlaybackService.class));
    }

    static void send(String action, long positionMs) {
        if (active == null) return;
        // Not notifyListeners(): Capacitor forgets its listeners whenever the page's #address changes.
        JSObject data = new JSObject();
        data.put("action", action);
        data.put("position", positionMs / 1000.0);
        active.getBridge().triggerWindowJSEvent("media-action", data.toString());
    }

    /** { playing, title, subtitle, position, duration, speed }, times in seconds. */
    @PluginMethod
    public void update(PluginCall call) {
        boolean playing = Boolean.TRUE.equals(call.getBoolean("playing", false));
        // Nothing to pause, and Android wouldn't let us start from the background.
        if (!playing && !PlaybackService.running) {
            call.resolve();
            return;
        }
        Intent i = new Intent(getContext(), PlaybackService.class)
            .putExtra("playing", playing)
            .putExtra("title", call.getString("title", ""))
            .putExtra("subtitle", call.getString("subtitle", ""))
            .putExtra("position", Math.round(call.getDouble("position", 0.0) * 1000))
            .putExtra("duration", Math.round(call.getDouble("duration", 0.0) * 1000))
            .putExtra("speed", call.getDouble("speed", 1.0).floatValue());
        try {
            if (PlaybackService.running) getContext().startService(i);
            else ContextCompat.startForegroundService(getContext(), i);
            call.resolve();
        } catch (IllegalStateException e) { // the music plays on without controls
            Log.w("MusicJar", "No media controls", e);
            call.reject("Not allowed right now");
        }
    }

    @PluginMethod
    public void clear(PluginCall call) {
        getContext().stopService(new Intent(getContext(), PlaybackService.class));
        call.resolve();
    }
}
