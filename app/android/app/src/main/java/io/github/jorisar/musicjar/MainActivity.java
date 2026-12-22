package io.github.jorisar.musicjar;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MediaControlsPlugin.class);
        registerPlugin(MidiInputPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
