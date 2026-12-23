package com.ibbanitravels.driver.tracking

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Looper
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleService
import androidx.lifecycle.lifecycleScope
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.ibbanitravels.driver.MainActivity
import com.ibbanitravels.driver.R
import com.ibbanitravels.driver.data.Fmt
import com.ibbanitravels.driver.data.Repo
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/**
 * Foreground service that keeps GPS running while a trip is active, including with the
 * screen off. Android shows a permanent notification while it runs.
 */
class TrackingService : LifecycleService() {

    companion object {
        private const val ACTION_START = "com.ibbanitravels.driver.START"
        private const val ACTION_STOP = "com.ibbanitravels.driver.STOP"
        private const val CHANNEL_ID = "trip"
        private const val NOTIFICATION_ID = 42

        fun start(context: Context) {
            ContextCompat.startForegroundService(context, Intent(context, TrackingService::class.java).setAction(ACTION_START))
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, TrackingService::class.java))
        }

        fun createChannel(context: Context) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val channel = NotificationChannel(CHANNEL_ID, "Trip tracking", NotificationManager.IMPORTANCE_LOW).apply {
                    description = "Shown while a trip is being recorded"
                    setShowBadge(false)
                }
                context.getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
            }
        }
    }

    private lateinit var fused: FusedLocationProviderClient
    private var updatesOn = false
    private var tickerJob: Job? = null
    private var wakeLock: PowerManager.WakeLock? = null
    private var lastNotifiedAt = 0L

    private val callback = object : LocationCallback() {
        override fun onLocationResult(result: LocationResult) {
            var kept = false
            result.locations.forEach { if (TripTracker.onLocation(this@TrackingService, it)) kept = true }
            if (TripTracker.flushDue()) TripTracker.flush(this@TrackingService)
            val now = System.currentTimeMillis()
            if (kept && now - lastNotifiedAt > 10_000) {
                lastNotifiedAt = now
                notifyProgress()
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        fused = LocationServices.getFusedLocationProviderClient(this)
        createChannel(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        super.onStartCommand(intent, flags, startId)
        if (intent?.action == ACTION_STOP) {
            stopSelf()
            return START_NOT_STICKY
        }
        // Started by the app, or restarted by Android after the process was killed (intent == null).
        val trip = TripTracker.restore(this)
        if (trip == null || !hasLocationPermission()) {
            stopSelf()
            return START_NOT_STICKY
        }
        try {
            ServiceCompat.startForeground(
                this, NOTIFICATION_ID, buildNotification(),
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION else 0,
            )
        } catch (e: Exception) {
            // Android refuses a location service started from the background without permission.
            stopSelf()
            return START_NOT_STICKY
        }
        if (intent == null) {
            // Process was restarted: bring back the route that was already uploaded.
            lifecycleScope.launch { runCatching { TripTracker.mergeUploadedRoute(Repo.route(trip.tripId)) } }
        }
        startUpdates()
        return START_STICKY
    }

    private fun hasLocationPermission() =
        ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED

    @Suppress("MissingPermission")
    private fun startUpdates() {
        if (updatesOn) return
        val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 4_000L)
            .setMinUpdateIntervalMillis(2_000L)
            .setMinUpdateDistanceMeters(5f)
            .setWaitForAccurateLocation(false)
            .build()
        fused.requestLocationUpdates(request, callback, Looper.getMainLooper())
        updatesOn = true
        TripTracker.setRunning(true)

        // Keeps the CPU awake so location callbacks and uploads continue with the screen off.
        wakeLock = getSystemService(PowerManager::class.java)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "IbbaniDriver:trip")
            .apply { setReferenceCounted(false); acquire(24 * 60 * 60 * 1000L) }

        // Uploads progress even when the vehicle is parked and no new points arrive.
        tickerJob = lifecycleScope.launch {
            while (isActive) {
                delay(TripTracker.FLUSH_INTERVAL_MS)
                if (TripTracker.flushDue()) TripTracker.flush(this@TrackingService)
            }
        }
    }

    private fun buildNotification(): Notification {
        val s = TripTracker.state.value
        val open = PendingIntent.getActivity(
            this, 0,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_trip)
            .setContentTitle("Trip in progress · ${Fmt.km(s.distanceKm)}")
            .setContentText(s.trip?.let { "${it.vehicleName} · ${Fmt.acLabel(it.ac)}" } ?: "Recording GPS")
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_NAVIGATION)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setContentIntent(open)
            .build()
    }

    private fun notifyProgress() {
        val nm = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) {
            nm.notify(NOTIFICATION_ID, buildNotification())
        }
    }

    override fun onDestroy() {
        if (updatesOn) {
            fused.removeLocationUpdates(callback)
            updatesOn = false
        }
        tickerJob?.cancel()
        wakeLock?.let { if (it.isHeld) it.release() }
        wakeLock = null
        TripTracker.setRunning(false)
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }
}
