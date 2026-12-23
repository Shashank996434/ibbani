package com.ibbanitravels.driver

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.google.firebase.FirebaseNetworkException
import com.google.firebase.auth.FirebaseAuthException
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestoreException
import com.ibbanitravels.driver.data.Assignment
import com.ibbanitravels.driver.data.Billing
import com.ibbanitravels.driver.data.Profile
import com.ibbanitravels.driver.data.Repo
import com.ibbanitravels.driver.data.TrackPoint
import com.ibbanitravels.driver.data.Trip
import com.ibbanitravels.driver.data.Vehicle
import com.ibbanitravels.driver.tracking.ActiveTrip
import com.ibbanitravels.driver.tracking.TrackingService
import com.ibbanitravels.driver.tracking.TripTracker
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

enum class Screen { Loading, Login, Home, Trip, Summary }

data class StartForm(
    val vehicleId: String = "",
    val ac: Boolean? = null,
    val withDriver: Boolean = true,
    val customerName: String = "",
    val customerPhone: String = "",
    val bookingId: String? = null,
)

data class UiState(
    val screen: Screen = Screen.Loading,
    val profile: Profile? = null,
    val vehicles: List<Vehicle> = emptyList(),
    val driverPerDay: Long = 800,
    val assignments: List<Assignment> = emptyList(),
    val trips: List<Trip> = emptyList(),
    val form: StartForm = StartForm(),
    val busy: Boolean = false,
    val loadingHome: Boolean = false,
    val error: String? = null,
    val summary: Trip? = null,
    val summaryRoute: List<TrackPoint> = emptyList(),
)

class AppViewModel(app: Application) : AndroidViewModel(app) {
    private val ctx get() = getApplication<Application>()
    private val _ui = MutableStateFlow(UiState())
    val ui: StateFlow<UiState> = _ui
    val track = TripTracker.state

    init {
        viewModelScope.launch {
            if (Repo.currentUid == null) {
                _ui.update { it.copy(screen = Screen.Login) }
                return@launch
            }
            try {
                val profile = Repo.requireDriver()
                _ui.update { it.copy(profile = profile) }
                openHomeOrTrip()
            } catch (e: Exception) {
                // Offline at launch with a trip running: keep recording rather than locking the driver out.
                if (TripTracker.restore(ctx) != null) {
                    _ui.update { it.copy(screen = Screen.Trip) }
                    TrackingService.start(ctx)
                } else {
                    _ui.update { it.copy(screen = Screen.Login, error = message(e)) }
                }
            }
        }
    }

    private fun openHomeOrTrip() {
        val active = TripTracker.restore(ctx)
        if (active != null) {
            _ui.update { it.copy(screen = Screen.Trip) }
            if (!TripTracker.state.value.running) TrackingService.start(ctx)
            viewModelScope.launch { runCatching { TripTracker.mergeUploadedRoute(Repo.route(active.tripId)) } }
        } else {
            _ui.update { it.copy(screen = Screen.Home) }
        }
        refreshHome()
    }

    fun dismissError() = _ui.update { it.copy(error = null) }
    fun showError(text: String) = _ui.update { it.copy(error = text) }

    // ----- Sign in / out -----

    fun signIn(email: String, password: String) {
        if (email.isBlank() || password.isBlank()) return showError("Enter your email and password.")
        _ui.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            try {
                val profile = Repo.signIn(email, password)
                _ui.update { it.copy(profile = profile, busy = false) }
                openHomeOrTrip()
            } catch (e: Exception) {
                _ui.update { it.copy(busy = false, error = message(e)) }
            }
        }
    }

    fun signOut() {
        if (TripTracker.state.value.trip != null) return showError("End the running trip before signing out.")
        Repo.signOut()
        _ui.value = UiState(screen = Screen.Login)
    }

    // ----- Home -----

    fun refreshHome() {
        val uid = Repo.currentUid ?: return
        _ui.update { it.copy(loadingHome = true) }
        viewModelScope.launch {
            try {
                val vehicles = Repo.vehicles()
                val driverPerDay = Repo.driverPerDay()
                val assignments = runCatching { Repo.assignments(uid) }.getOrDefault(emptyList())
                val trips = Repo.myTrips(uid)
                // A booking whose trip has already been driven is done, even before the office closes it.
                val doneBookings = trips.mapNotNull { it.bookingId }.toSet()
                val openJobs = assignments.filter { it.bookingId !in doneBookings }
                _ui.update { s ->
                    val form = if (s.form.vehicleId.isEmpty() && vehicles.size == 1) s.form.copy(vehicleId = vehicles[0].id) else s.form
                    s.copy(vehicles = vehicles, driverPerDay = driverPerDay, assignments = openJobs, trips = trips, form = form, loadingHome = false)
                }
            } catch (e: Exception) {
                _ui.update { it.copy(loadingHome = false, error = message(e)) }
            }
        }
    }

    fun updateForm(change: (StartForm) -> StartForm) = _ui.update { it.copy(form = change(it.form)) }

    fun useAssignment(a: Assignment) = updateForm {
        StartForm(
            vehicleId = a.vehicleId,
            ac = a.ac,
            withDriver = a.withDriver,
            customerName = a.customerName,
            customerPhone = a.customerPhone,
            bookingId = a.bookingId,
        )
    }

    fun formProblem(): String? {
        val s = _ui.value
        val f = s.form
        return when {
            s.vehicles.none { it.id == f.vehicleId } -> "Choose the vehicle."
            f.ac == null -> "Choose AC or Non-AC."
            f.customerPhone.isNotBlank() && f.customerPhone.count { it.isDigit() } < 10 -> "Customer mobile number looks wrong."
            else -> null
        }
    }

    /** Call after location permission is granted. */
    fun startTrip() {
        formProblem()?.let { return showError(it) }
        val s = _ui.value
        val profile = s.profile ?: return
        val f = s.form
        val vehicle = s.vehicles.first { it.id == f.vehicleId }
        val ac = f.ac == true
        val now = System.currentTimeMillis()
        val id = Repo.newTripId()
        val trip = ActiveTrip(
            tripId = id,
            vehicleName = vehicle.name,
            plate = vehicle.plate,
            ac = ac,
            ratePerKm = vehicle.rate(ac),
            withDriver = f.withDriver,
            driverPerDay = if (f.withDriver) s.driverPerDay else 0L,
            customerName = f.customerName.trim(),
            customerPhone = f.customerPhone.trim(),
            startedAtMs = now,
        )
        _ui.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            try {
                Repo.createTrip(
                    id,
                    mapOf(
                        "driverUid" to profile.uid,
                        "driverName" to profile.name,
                        "vehicleId" to vehicle.id,
                        "vehicleName" to vehicle.name,
                        "plate" to vehicle.plate,
                        "ac" to if (ac) "ac" else "nonAc",
                        "ratePerKm" to trip.ratePerKm,
                        "withDriver" to trip.withDriver,
                        "driverPerDay" to trip.driverPerDay,
                        "bookingId" to f.bookingId,
                        "customerName" to trip.customerName,
                        "customerPhone" to trip.customerPhone,
                        "status" to "active",
                        "startedAt" to FieldValue.serverTimestamp(),
                        "startedAtMs" to now,
                        "updatedAt" to FieldValue.serverTimestamp(),
                        "distanceKm" to 0.0,
                        "chunkCount" to 0,
                        "paid" to false,
                    ),
                )
                TripTracker.begin(ctx, trip)
                TrackingService.start(ctx)
                _ui.update { it.copy(busy = false, screen = Screen.Trip, form = StartForm()) }
            } catch (e: Exception) {
                _ui.update { it.copy(busy = false, error = message(e)) }
            }
        }
    }

    fun resumeTracking() = TrackingService.start(ctx)

    // ----- Trip -----

    fun endTrip() {
        val state = TripTracker.state.value
        val trip = state.trip ?: return
        _ui.update { it.copy(busy = true) }
        TrackingService.stop(ctx)
        TripTracker.flush(ctx) // queued before the "completed" update, so it is applied first
        val end = System.currentTimeMillis()
        val distanceKm = state.distanceKm
        val bill = Billing.compute(distanceKm, trip.ratePerKm, trip.withDriver, trip.driverPerDay, trip.startedAtMs, end)
        val route = TripTracker.state.value.points
        viewModelScope.launch {
            try {
                Repo.completeTrip(trip.tripId, distanceKm, end, bill)
            } catch (e: Exception) {
                showError("The trip ended but could not be saved yet: ${message(e)} It will be sent when there is signal.")
            }
            TripTracker.clear(ctx)
            val done = Trip(
                id = trip.tripId, vehicleName = trip.vehicleName, plate = trip.plate, ac = trip.ac,
                ratePerKm = trip.ratePerKm, withDriver = trip.withDriver, driverPerDay = trip.driverPerDay,
                customerName = trip.customerName, customerPhone = trip.customerPhone, status = "completed",
                startedAtMs = trip.startedAtMs, endedAtMs = end, distanceKm = distanceKm, bill = bill,
            )
            _ui.update { it.copy(busy = false, screen = Screen.Summary, summary = done, summaryRoute = route) }
            refreshHome()
        }
    }

    // ----- Summary -----

    fun openTrip(t: Trip) {
        if (t.status == "active" && TripTracker.state.value.trip?.tripId == t.id) {
            _ui.update { it.copy(screen = Screen.Trip) }
            return
        }
        _ui.update { it.copy(screen = Screen.Summary, summary = t, summaryRoute = emptyList()) }
        viewModelScope.launch {
            val route = runCatching { Repo.route(t.id) }.getOrDefault(emptyList())
            _ui.update { if (it.summary?.id == t.id) it.copy(summaryRoute = route) else it }
        }
    }

    fun closeSummary() = _ui.update { it.copy(screen = Screen.Home, summary = null, summaryRoute = emptyList()) }

    private fun message(e: Exception): String = when (e) {
        is Repo.NotADriver -> e.message.orEmpty()
        is FirebaseNetworkException -> "No internet connection. Check mobile data and try again."
        is FirebaseAuthException -> when (e.errorCode) {
            "ERROR_INVALID_CREDENTIAL", "ERROR_WRONG_PASSWORD", "ERROR_USER_NOT_FOUND", "ERROR_INVALID_EMAIL" -> "Wrong email or password."
            "ERROR_USER_DISABLED" -> "This account is disabled. Please call the office."
            "ERROR_TOO_MANY_REQUESTS" -> "Too many attempts. Wait a few minutes and try again."
            else -> e.localizedMessage ?: "Sign-in failed."
        }
        is FirebaseFirestoreException -> when (e.code) {
            FirebaseFirestoreException.Code.PERMISSION_DENIED -> "Not allowed. Your driver account may be disabled; please call the office."
            FirebaseFirestoreException.Code.UNAVAILABLE -> "No internet connection. Check mobile data and try again."
            else -> e.localizedMessage ?: "Database error."
        }
        else -> e.localizedMessage ?: "Something went wrong."
    }
}
