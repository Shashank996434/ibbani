package com.ibbanitravels.driver.data

import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Query
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withTimeoutOrNull

/** All Firebase access for the driver app. Collections match firestore.rules. */
object Repo {
    private val auth: FirebaseAuth get() = FirebaseAuth.getInstance()
    private val db: FirebaseFirestore get() = FirebaseFirestore.getInstance()

    val currentUid: String? get() = auth.currentUser?.uid

    class NotADriver(message: String) : Exception(message)

    suspend fun signIn(email: String, password: String): Profile {
        auth.signInWithEmailAndPassword(email.trim(), password).await()
        return requireDriver()
    }

    /** Loads the signed-in user's profile and checks they are an active driver. */
    suspend fun requireDriver(): Profile {
        val user = auth.currentUser ?: throw NotADriver("Please sign in.")
        val snap = db.collection("users").document(user.uid).get().await()
        if (!snap.exists()) {
            auth.signOut()
            throw NotADriver("This account is not set up as a driver. Ask the office to add you in the admin panel.")
        }
        val profile = Profile(
            uid = user.uid,
            name = snap.getString("name") ?: user.email.orEmpty(),
            phone = snap.getString("phone").orEmpty(),
            email = snap.getString("email") ?: user.email.orEmpty(),
            role = snap.getString("role").orEmpty(),
            active = snap.getBoolean("active") == true,
        )
        if (profile.role != "driver" || !profile.active) {
            auth.signOut()
            throw NotADriver(if (profile.role == "driver") "Your driver account is disabled. Please call the office." else "This account is not a driver account.")
        }
        return profile
    }

    fun signOut() = auth.signOut()

    suspend fun vehicles(): List<Vehicle> =
        db.collection("vehicles").get().await().documents
            .filter { it.getBoolean("active") != false }
            .sortedBy { it.getLong("order") ?: 99L }
            .map { d ->
                Vehicle(
                    id = d.id,
                    name = d.getString("name").orEmpty(),
                    plate = d.getString("plate").orEmpty(),
                    category = d.getString("category").orEmpty(),
                    rateAc = d.getDouble("perKm.ac") ?: 0.0,
                    rateNonAc = d.getDouble("perKm.nonAc") ?: 0.0,
                )
            }

    suspend fun driverPerDay(): Long =
        db.collection("settings").document("pricing").get().await().getLong("driverPerDay") ?: 800L

    suspend fun assignments(uid: String): List<Assignment> =
        db.collection("assignments").whereEqualTo("driverUid", uid).get().await().documents
            .filter { it.getString("status") == "new" || it.getString("status") == "confirmed" }
            .map { d ->
                Assignment(
                    bookingId = d.getString("bookingId") ?: d.id,
                    vehicleId = d.getString("vehicleId").orEmpty(),
                    vehicleName = d.getString("vehicleName").orEmpty(),
                    ac = d.getString("ac") == "ac",
                    withDriver = d.getBoolean("withDriver") == true,
                    customerName = d.getString("customerName").orEmpty(),
                    customerPhone = d.getString("customerPhone").orEmpty(),
                    pickupAddress = d.getString("pickupAddress").orEmpty(),
                    pickupLat = d.getDouble("pickupLat"),
                    pickupLng = d.getDouble("pickupLng"),
                    pickupDate = d.getString("pickupDate").orEmpty(),
                    returnDate = d.getString("returnDate").orEmpty(),
                    requests = d.getString("requests").orEmpty(),
                )
            }
            .sortedBy { it.pickupDate }

    suspend fun myTrips(uid: String): List<Trip> =
        db.collection("trips").whereEqualTo("driverUid", uid).limit(100).get().await().documents
            .map(::toTrip)
            .sortedByDescending { it.startedAtMs }

    suspend fun trip(id: String): Trip? {
        val snap = db.collection("trips").document(id).get().await()
        return if (snap.exists()) toTrip(snap) else null
    }

    private fun toTrip(d: DocumentSnapshot): Trip {
        val billMap = d.get("bill") as? Map<*, *>
        val bill = billMap?.let {
            Bill(
                km = (it["km"] as? Number)?.toDouble() ?: 0.0,
                kmCharge = (it["kmCharge"] as? Number)?.toLong() ?: 0L,
                days = (it["days"] as? Number)?.toInt() ?: 1,
                driverCharge = (it["driverCharge"] as? Number)?.toLong() ?: 0L,
                total = (it["total"] as? Number)?.toLong() ?: 0L,
            )
        }
        return Trip(
            id = d.id,
            vehicleName = d.getString("vehicleName").orEmpty(),
            plate = d.getString("plate").orEmpty(),
            ac = d.getString("ac") == "ac",
            ratePerKm = d.getDouble("ratePerKm") ?: 0.0,
            withDriver = d.getBoolean("withDriver") == true,
            driverPerDay = d.getLong("driverPerDay") ?: 0L,
            customerName = d.getString("customerName").orEmpty(),
            customerPhone = d.getString("customerPhone").orEmpty(),
            status = d.getString("status").orEmpty(),
            startedAtMs = d.getLong("startedAtMs") ?: 0L,
            endedAtMs = d.getLong("endedAtMs"),
            distanceKm = d.getDouble("distanceKm") ?: 0.0,
            bill = bill,
            bookingId = d.getString("bookingId"),
        )
    }

    fun newTripId(): String = db.collection("trips").document().id

    /**
     * Creates the trip. Waits up to 10 s for the server so a rules rejection (e.g. disabled driver)
     * is reported; when offline the write stays queued and is sent later.
     */
    suspend fun createTrip(id: String, data: Map<String, Any?>) {
        val task = db.collection("trips").document(id).set(data)
        withTimeoutOrNull(10_000) { task.await() }
    }

    /** Queued writes: Firestore sends them in order when there is signal. */
    fun uploadChunk(tripId: String, seq: Int, points: List<TrackPoint>) {
        db.collection("trips").document(tripId).collection("chunks").document(seq.toString().padStart(6, '0'))
            .set(
                mapOf(
                    "seq" to seq,
                    "points" to points.map { mapOf("lat" to it.lat, "lng" to it.lng, "t" to it.t) },
                    "createdAt" to FieldValue.serverTimestamp(),
                )
            )
    }

    fun updateProgress(tripId: String, distanceKm: Double, last: TrackPoint?, chunkCount: Int) {
        val update = mutableMapOf<String, Any?>(
            "distanceKm" to distanceKm,
            "chunkCount" to chunkCount,
            "updatedAt" to FieldValue.serverTimestamp(),
        )
        if (last != null) {
            update["lastLat"] = last.lat
            update["lastLng"] = last.lng
            update["lastAt"] = last.t
        }
        db.collection("trips").document(tripId).update(update)
    }

    suspend fun completeTrip(tripId: String, distanceKm: Double, endedAtMs: Long, bill: Bill) {
        val task = db.collection("trips").document(tripId).update(
            mapOf(
                "status" to "completed",
                "distanceKm" to distanceKm,
                "endedAt" to FieldValue.serverTimestamp(),
                "endedAtMs" to endedAtMs,
                "updatedAt" to FieldValue.serverTimestamp(),
                "bill" to mapOf(
                    "km" to bill.km,
                    "kmCharge" to bill.kmCharge,
                    "days" to bill.days,
                    "driverCharge" to bill.driverCharge,
                    "total" to bill.total,
                ),
            )
        )
        withTimeoutOrNull(10_000) { task.await() }
    }

    suspend fun route(tripId: String): List<TrackPoint> =
        db.collection("trips").document(tripId).collection("chunks").orderBy("seq", Query.Direction.ASCENDING)
            .get().await().documents
            .flatMap { d ->
                (d.get("points") as? List<*>).orEmpty().mapNotNull { p ->
                    val m = p as? Map<*, *> ?: return@mapNotNull null
                    TrackPoint(
                        lat = (m["lat"] as? Number)?.toDouble() ?: return@mapNotNull null,
                        lng = (m["lng"] as? Number)?.toDouble() ?: return@mapNotNull null,
                        t = (m["t"] as? Number)?.toLong() ?: 0L,
                    )
                }
            }
}
