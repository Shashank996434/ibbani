package com.ibbanitravels.driver.data

import java.text.NumberFormat
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.roundToLong

data class Profile(
    val uid: String,
    val name: String,
    val phone: String,
    val email: String,
    val role: String,
    val active: Boolean,
)

data class Vehicle(
    val id: String,
    val name: String,
    val plate: String,
    val category: String,
    val rateAc: Double,
    val rateNonAc: Double,
) {
    fun rate(ac: Boolean) = if (ac) rateAc else rateNonAc
}

/** A booking the admin assigned to this driver (no ID numbers). */
data class Assignment(
    val bookingId: String,
    val vehicleId: String,
    val vehicleName: String,
    val ac: Boolean,
    val withDriver: Boolean,
    val customerName: String,
    val customerPhone: String,
    val pickupAddress: String,
    val pickupLat: Double?,
    val pickupLng: Double?,
    val pickupDate: String,
    val returnDate: String,
    val requests: String,
)

data class TrackPoint(val lat: Double, val lng: Double, val t: Long)

data class Bill(val km: Double, val kmCharge: Long, val days: Int, val driverCharge: Long, val total: Long)

data class Trip(
    val id: String,
    val vehicleName: String,
    val plate: String,
    val ac: Boolean,
    val ratePerKm: Double,
    val withDriver: Boolean,
    val driverPerDay: Long,
    val customerName: String,
    val customerPhone: String,
    val status: String,
    val startedAtMs: Long,
    val endedAtMs: Long?,
    val distanceKm: Double,
    val bill: Bill?,
    val bookingId: String? = null,
)

/** Same formula as the admin panel (docs/js/db.js computeBill). */
object Billing {
    private const val IST_OFFSET_MS = 19_800_000L // UTC+5:30
    private const val DAY_MS = 86_400_000L

    fun compute(km: Double, ratePerKm: Double, withDriver: Boolean, driverPerDay: Long, startMs: Long, endMs: Long): Bill {
        val kmRounded = (km * 10).roundToLong() / 10.0
        val kmCharge = (kmRounded * ratePerKm).roundToLong()
        val days = calendarDaysIST(startMs, endMs)
        val driverCharge = if (withDriver) driverPerDay * days else 0L
        return Bill(kmRounded, kmCharge, days, driverCharge, kmCharge + driverCharge)
    }

    fun calendarDaysIST(startMs: Long, endMs: Long): Int {
        val start = Math.floorDiv(startMs + IST_OFFSET_MS, DAY_MS)
        val end = Math.floorDiv(endMs + IST_OFFSET_MS, DAY_MS)
        return maxOf(1, (end - start + 1).toInt())
    }
}

object Fmt {
    private val locale: Locale = Locale.forLanguageTag("en-IN")
    private val money: NumberFormat = NumberFormat.getCurrencyInstance(locale).apply {
        currency = java.util.Currency.getInstance("INR")
        maximumFractionDigits = 0
    }

    fun inr(value: Number): String = money.format(value.toDouble())
    fun rate(value: Double): String = if (value % 1.0 == 0.0) inr(value) else "₹" + String.format(locale, "%.1f", value)
    fun km(value: Double): String = String.format(locale, "%.1f km", value)
    fun dateTime(ms: Long): String = SimpleDateFormat("d MMM, h:mm a", locale).format(Date(ms))
    fun day(iso: String): String = runCatching {
        SimpleDateFormat("d MMM yyyy", locale).format(SimpleDateFormat("yyyy-MM-dd", Locale.US).parse(iso)!!)
    }.getOrDefault(iso)

    fun duration(ms: Long): String {
        val totalMin = (ms / 60_000).coerceAtLeast(0)
        val h = totalMin / 60
        val m = totalMin % 60
        return if (h > 0) "${h} h ${m} min" else "${m} min"
    }

    fun acLabel(ac: Boolean) = if (ac) "AC" else "Non-AC"

    /** WhatsApp wants the number with country code and no symbols. */
    fun waNumber(phone: String): String {
        val d = phone.filter { it.isDigit() }
        return if (d.length == 10) "91$d" else d
    }
}
