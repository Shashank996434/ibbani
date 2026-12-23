package com.ibbanitravels.driver.tracking

import android.content.Context
import android.location.Location
import com.ibbanitravels.driver.data.Repo
import com.ibbanitravels.driver.data.TrackPoint
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

/** What the app knows about the trip being recorded on this phone. */
data class ActiveTrip(
    val tripId: String,
    val vehicleName: String,
    val plate: String,
    val ac: Boolean,
    val ratePerKm: Double,
    val withDriver: Boolean,
    val driverPerDay: Long,
    val customerName: String,
    val customerPhone: String,
    val startedAtMs: Long,
)

data class TrackState(
    val trip: ActiveTrip? = null,
    val points: List<TrackPoint> = emptyList(),
    val distanceM: Double = 0.0,
    val running: Boolean = false,
    val lastFixAt: Long = 0L,
    val accuracyM: Float? = null,
) {
    val distanceKm: Double get() = distanceM / 1000.0
}

/**
 * Owns the recorded route: filters GPS noise, adds up the distance, batches points into
 * Firestore chunks, and persists progress so a trip survives the app being killed.
 * The [TrackingService] feeds it locations; the UI observes [state].
 */
object TripTracker {
    private const val PREFS = "active_trip"
    private const val MAX_ACCURACY_M = 35f      // ignore fixes worse than this
    private const val MIN_STEP_M = 10.0         // ignore jitter while standing still
    private const val MAX_SPEED_MPS = 55.0      // ~200 km/h: anything faster is a GPS jump
    private const val CHUNK_SIZE = 40
    const val FLUSH_INTERVAL_MS = 30_000L

    private val _state = MutableStateFlow(TrackState())
    val state: StateFlow<TrackState> = _state

    private val buffer = mutableListOf<TrackPoint>()
    private var seq = 0
    private var lastAccepted: TrackPoint? = null
    private var lastFlushAt = 0L

    // ----- Lifecycle -----

    fun begin(context: Context, trip: ActiveTrip) {
        synchronized(this) {
            buffer.clear()
            seq = 0
            lastAccepted = null
            lastFlushAt = System.currentTimeMillis()
            _state.value = TrackState(trip = trip)
            save(context)
        }
    }

    /** Loads an unfinished trip from storage (after the app or phone restarted). */
    fun restore(context: Context): ActiveTrip? = synchronized(this) {
        _state.value.trip?.let { return it }
        val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val id = p.getString("tripId", null) ?: return null
        val trip = ActiveTrip(
            tripId = id,
            vehicleName = p.getString("vehicleName", "").orEmpty(),
            plate = p.getString("plate", "").orEmpty(),
            ac = p.getBoolean("ac", false),
            ratePerKm = p.getFloat("ratePerKm", 0f).toDouble(),
            withDriver = p.getBoolean("withDriver", false),
            driverPerDay = p.getLong("driverPerDay", 0L),
            customerName = p.getString("customerName", "").orEmpty(),
            customerPhone = p.getString("customerPhone", "").orEmpty(),
            startedAtMs = p.getLong("startedAtMs", System.currentTimeMillis()),
        )
        seq = p.getInt("seq", 0)
        // Doubles are stored as raw bits so the distance and position keep full precision.
        val distance = Double.fromBits(p.getLong("distanceBits", 0.0.toBits()))
        lastAccepted = if (p.contains("lastLatBits")) {
            TrackPoint(Double.fromBits(p.getLong("lastLatBits", 0L)), Double.fromBits(p.getLong("lastLngBits", 0L)), p.getLong("lastT", 0L))
        } else null
        lastFlushAt = System.currentTimeMillis()
        _state.value = TrackState(trip = trip, distanceM = distance, points = listOfNotNull(lastAccepted))
        trip
    }

    /** Adds the route already uploaded (from Firestore's cache or server) in front of new points. */
    fun mergeUploadedRoute(uploaded: List<TrackPoint>) {
        if (uploaded.isEmpty()) return
        val lastUploaded = uploaded.last().t
        _state.update { s -> s.copy(points = uploaded + s.points.filter { it.t > lastUploaded }) }
    }

    fun setRunning(running: Boolean) = _state.update { it.copy(running = running) }

    fun clear(context: Context) {
        synchronized(this) {
            buffer.clear()
            seq = 0
            lastAccepted = null
            _state.value = TrackState()
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().apply()
        }
    }

    // ----- Recording -----

    /** Returns true when the fix was kept as part of the route. */
    fun onLocation(context: Context, loc: Location): Boolean = synchronized(this) {
        val trip = _state.value.trip ?: return false
        _state.update { it.copy(lastFixAt = System.currentTimeMillis(), accuracyM = if (loc.hasAccuracy()) loc.accuracy else null) }
        if (loc.hasAccuracy() && loc.accuracy > MAX_ACCURACY_M) return false
        if (loc.time < trip.startedAtMs - 60_000) return false // stale fix from before the trip

        val point = TrackPoint(loc.latitude, loc.longitude, loc.time)
        val last = lastAccepted
        var step = 0.0
        if (last != null) {
            step = distanceMeters(last, point)
            if (step < MIN_STEP_M) return false
            val seconds = (point.t - last.t) / 1000.0
            if (seconds > 0 && step / seconds > MAX_SPEED_MPS) return false
        }
        lastAccepted = point
        buffer.add(point)
        _state.update { it.copy(points = it.points + point, distanceM = it.distanceM + step) }
        if (buffer.size >= CHUNK_SIZE) flush(context)
        else save(context)
        true
    }

    /** Uploads buffered points and progress. Safe offline: Firestore queues the writes. */
    fun flush(context: Context) {
        synchronized(this) {
            val trip = _state.value.trip ?: return
            lastFlushAt = System.currentTimeMillis()
            if (buffer.isNotEmpty()) {
                Repo.uploadChunk(trip.tripId, seq, buffer.toList())
                seq += 1
                buffer.clear()
            }
            Repo.updateProgress(trip.tripId, _state.value.distanceKm, lastAccepted, seq)
            save(context)
        }
    }

    fun flushDue(): Boolean = System.currentTimeMillis() - lastFlushAt >= FLUSH_INTERVAL_MS

    private fun save(context: Context) {
        val s = _state.value
        val trip = s.trip ?: return
        val last = lastAccepted
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().apply {
            putString("tripId", trip.tripId)
            putString("vehicleName", trip.vehicleName)
            putString("plate", trip.plate)
            putBoolean("ac", trip.ac)
            putFloat("ratePerKm", trip.ratePerKm.toFloat())
            putBoolean("withDriver", trip.withDriver)
            putLong("driverPerDay", trip.driverPerDay)
            putString("customerName", trip.customerName)
            putString("customerPhone", trip.customerPhone)
            putLong("startedAtMs", trip.startedAtMs)
            putInt("seq", seq)
            putLong("distanceBits", s.distanceM.toBits())
            if (last != null) {
                putLong("lastLatBits", last.lat.toBits())
                putLong("lastLngBits", last.lng.toBits())
                putLong("lastT", last.t)
            }
        }.apply()
    }

    fun distanceMeters(a: TrackPoint, b: TrackPoint): Double {
        val r = 6_371_000.0
        val dLat = Math.toRadians(b.lat - a.lat)
        val dLng = Math.toRadians(b.lng - a.lng)
        val h = sin(dLat / 2) * sin(dLat / 2) +
            cos(Math.toRadians(a.lat)) * cos(Math.toRadians(b.lat)) * sin(dLng / 2) * sin(dLng / 2)
        return 2 * r * atan2(sqrt(h), sqrt(1 - h))
    }
}
