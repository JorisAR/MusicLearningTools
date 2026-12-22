package io.github.jorisar.musicjar;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.drawable.Icon;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import androidx.core.content.ContextCompat;

/**
 * Keeps the music going with the screen off, and shows the controls on the lock screen.
 * The web page makes the sound. This only holds its place and passes button presses back.
 */
public class PlaybackService extends Service {
    static boolean running = false;
    private static final String CHANNEL = "playback";
    private static final int ID = 1;
    private static final long IDLE = 10 * 60 * 1000; // paused for this long: let go
    private static final long HOLD = 4 * 60 * 60 * 1000; // never keep the phone awake longer than this

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable quit = this::stopSelf;
    private MediaSession session;
    private PowerManager.WakeLock wake;
    private AudioManager audio;
    private AudioFocusRequest focus;
    private boolean focused = false;
    private boolean playing = false;
    private boolean resume = false; // paused by a call or a notification, not by the user

    private final AudioManager.OnAudioFocusChangeListener onFocus = (change) -> {
        if (change == AudioManager.AUDIOFOCUS_GAIN) {
            if (resume) MediaControlsPlugin.send("play", 0);
            resume = false;
        } else if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            resume = playing && change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT;
            if (change == AudioManager.AUDIOFOCUS_LOSS) focused = false;
            if (playing) MediaControlsPlugin.send("pause", 0);
        }
    };

    /** The headphones came off or lost their connection. */
    private final BroadcastReceiver noisy = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (playing) MediaControlsPlugin.send("pause", 0);
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        running = true;
        audio = (AudioManager) getSystemService(AUDIO_SERVICE);
        wake = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "MusicJar:playback");
        wake.setReferenceCounted(false);
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel c = new NotificationChannel(CHANNEL, "Playback", NotificationManager.IMPORTANCE_LOW);
            c.setShowBadge(false);
            getSystemService(NotificationManager.class).createNotificationChannel(c);
        }
        session = new MediaSession(this, "MusicJar");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { user("play"); }
            @Override public void onPause() { user("pause"); }
            @Override public void onStop() { user("pause"); }
            @Override public void onSkipToNext() { user("next"); }
            @Override public void onSkipToPrevious() { user("previous"); }
            @Override public void onSeekTo(long pos) { MediaControlsPlugin.send("seek", pos); }
        });
        session.setActive(true);
        ContextCompat.registerReceiver(this, noisy, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    private void user(String action) {
        resume = false;
        MediaControlsPlugin.send(action, 0);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (intent.getAction() != null) { // a button on the notification
            user(intent.getAction());
            return START_NOT_STICKY;
        }
        playing = intent.getBooleanExtra("playing", false);
        String title = intent.getStringExtra("title");
        String subtitle = intent.getStringExtra("subtitle");

        session.setMetadata(new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, subtitle)
            .putLong(MediaMetadata.METADATA_KEY_DURATION, intent.getLongExtra("duration", 0))
            .build());
        session.setPlaybackState(new PlaybackState.Builder()
            .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_STOP
                | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_SEEK_TO)
            .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, intent.getLongExtra("position", 0), intent.getFloatExtra("speed", 1f))
            .build());

        Notification n = notification(title, subtitle);
        if (Build.VERSION.SDK_INT >= 29) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        else startForeground(ID, n);

        handler.removeCallbacks(quit);
        if (playing) {
            wake.acquire(HOLD);
            takeFocus();
        } else {
            if (wake.isHeld()) wake.release();
            handler.postDelayed(quit, IDLE);
        }
        return START_NOT_STICKY;
    }

    /** Other players stop when we start, as they would for any music app. */
    private void takeFocus() {
        if (focused) return;
        int got;
        if (Build.VERSION.SDK_INT >= 26) {
            if (focus == null) focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
                .setOnAudioFocusChangeListener(onFocus)
                .build();
            got = audio.requestAudioFocus(focus);
        } else {
            got = audio.requestAudioFocus(onFocus, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN);
        }
        focused = got == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
    }

    private Notification.Action action(int icon, String label, String what) {
        PendingIntent p = PendingIntent.getService(this, what.hashCode(), new Intent(this, PlaybackService.class).setAction(what), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new Notification.Action.Builder(Icon.createWithResource(this, icon), label, p).build();
    }

    private Notification notification(String title, String subtitle) {
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
        return b.setSmallIcon(R.drawable.ic_stat_playing)
            .setContentTitle(title)
            .setContentText(subtitle)
            .setContentIntent(open)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setShowWhen(false)
            .addAction(action(android.R.drawable.ic_media_previous, "Back", "previous"))
            .addAction(playing ? action(android.R.drawable.ic_media_pause, "Pause", "pause") : action(android.R.drawable.ic_media_play, "Play", "play"))
            .addAction(action(android.R.drawable.ic_media_next, "Forward", "next"))
            .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0, 1, 2))
            .build();
    }

    /** Swiped away from the recent apps: the page is gone, so the music is too. */
    @Override
    public void onTaskRemoved(Intent rootIntent) {
        stopSelf();
    }

    @Override
    public void onDestroy() {
        running = false;
        handler.removeCallbacks(quit);
        unregisterReceiver(noisy);
        if (wake.isHeld()) wake.release();
        if (Build.VERSION.SDK_INT >= 26) {
            if (focus != null) audio.abandonAudioFocusRequest(focus);
        } else {
            audio.abandonAudioFocus(onFocus);
        }
        session.release();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
