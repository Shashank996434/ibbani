package com.ibbanitravels.driver.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.ibbanitravels.driver.data.Billing
import com.ibbanitravels.driver.data.Fmt
import com.ibbanitravels.driver.data.TrackPoint
import com.ibbanitravels.driver.data.Trip
import com.ibbanitravels.driver.tracking.TrackState
import com.ibbanitravels.driver.ui.RouteMap
import com.ibbanitravels.driver.ui.theme.Amber
import com.ibbanitravels.driver.ui.theme.Cream
import com.ibbanitravels.driver.ui.theme.Danger
import com.ibbanitravels.driver.ui.theme.Forest
import com.ibbanitravels.driver.ui.theme.LiveGreen
import kotlinx.coroutines.delay

@Composable
fun TripScreen(track: TrackState, busy: Boolean, onEnd: () -> Unit, onResume: () -> Unit) {
    val trip = track.trip ?: return
    var confirm by remember { mutableStateOf(false) }
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) {
        while (true) { now = System.currentTimeMillis(); delay(1_000) }
    }
    val bill = Billing.compute(track.distanceKm, trip.ratePerKm, trip.withDriver, trip.driverPerDay, trip.startedAtMs, now)
    val gpsFresh = now - track.lastFixAt < 20_000

    Box(Modifier.fillMaxSize()) {
        RouteMap(points = track.points, follow = true, modifier = Modifier.fillMaxSize())

        // GPS status
        Row(
            Modifier
                .statusBarsPadding()
                .padding(12.dp)
                .clip(RoundedCornerShape(50))
                .background(Color.White)
                .padding(horizontal = 14.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            val color = when {
                !track.running -> Danger
                gpsFresh -> LiveGreen
                else -> Amber
            }
            Box(Modifier.size(10.dp).clip(CircleShape).background(color))
            Spacer(Modifier.size(8.dp))
            Text(
                when {
                    !track.running -> "Tracking paused"
                    !gpsFresh -> "Waiting for GPS signal…"
                    else -> "Recording · GPS ±${track.accuracyM?.toInt() ?: "?"} m"
                },
                fontWeight = FontWeight.SemiBold, color = Forest, fontSize = 14.sp,
            )
        }

        Card(
            Modifier.align(Alignment.BottomCenter).fillMaxWidth().navigationBarsPadding().padding(12.dp),
            shape = RoundedCornerShape(22.dp),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
            elevation = CardDefaults.cardElevation(8.dp),
        ) {
            Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("${trip.vehicleName} · ${Fmt.acLabel(trip.ac)} · ${Fmt.rate(trip.ratePerKm)}/km", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 14.sp)
                Row(verticalAlignment = Alignment.Bottom) {
                    Text(String.format(java.util.Locale.US, "%.1f", track.distanceKm), fontSize = 46.sp, fontWeight = FontWeight.Bold, color = Forest)
                    Text(" km", fontSize = 20.sp, color = Forest, modifier = Modifier.padding(bottom = 8.dp))
                    Spacer(Modifier.weight(1f))
                    Column(horizontalAlignment = Alignment.End) {
                        Text(Fmt.duration(now - trip.startedAtMs), fontWeight = FontWeight.SemiBold, color = Forest)
                        Text("Bill so far ${Fmt.inr(bill.total)}", fontSize = 14.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
                if (trip.customerName.isNotBlank()) Text("Customer: ${trip.customerName}", fontSize = 14.sp, color = Forest)
                if (!track.running) {
                    OutlinedButton(onClick = onResume, modifier = Modifier.fillMaxWidth()) { Text("Resume tracking") }
                }
                Button(
                    onClick = { confirm = true }, enabled = !busy,
                    colors = ButtonDefaults.buttonColors(containerColor = Danger),
                    modifier = Modifier.fillMaxWidth().height(54.dp),
                ) {
                    if (busy) CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp, color = Color.White)
                    else Text("End trip", fontSize = 18.sp)
                }
            }
        }
    }

    if (confirm) {
        AlertDialog(
            onDismissRequest = { confirm = false },
            title = { Text("End this trip?") },
            text = { Text("GPS recording stops and the bill is calculated for ${Fmt.km(track.distanceKm)}.") },
            confirmButton = { TextButton(onClick = { confirm = false; onEnd() }) { Text("End trip", color = Danger) } },
            dismissButton = { TextButton(onClick = { confirm = false }) { Text("Keep recording") } },
        )
    }
}

@Composable
fun SummaryScreen(trip: Trip, route: List<TrackPoint>, onShareBill: () -> Unit, onDone: () -> Unit) {
    BackHandler(onBack = onDone)
    val bill = trip.bill
    Column(
        Modifier.fillMaxSize().background(Cream).safeDrawingPadding().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(if (trip.status == "completed") "Trip summary" else "Trip", fontSize = 24.sp, fontWeight = FontWeight.Bold, color = Forest, modifier = Modifier.weight(1f))
            TextButton(onClick = onDone) { Text("Close") }
        }
        Card(shape = RoundedCornerShape(18.dp)) {
            if (route.isEmpty()) {
                Box(Modifier.fillMaxWidth().height(260.dp).background(Color(0xFFE6EFE8)), contentAlignment = Alignment.Center) {
                    Text("Loading route…", color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            } else {
                RouteMap(points = route, follow = false, modifier = Modifier.fillMaxWidth().height(260.dp))
            }
        }
        Card(shape = RoundedCornerShape(18.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
            Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("${trip.vehicleName} · ${trip.plate}", fontWeight = FontWeight.Bold, color = Forest)
                SummaryRow("Started", Fmt.dateTime(trip.startedAtMs))
                SummaryRow("Ended", trip.endedAtMs?.let(Fmt::dateTime) ?: "In progress")
                trip.endedAtMs?.let { SummaryRow("Duration", Fmt.duration(it - trip.startedAtMs)) }
                if (trip.customerName.isNotBlank()) SummaryRow("Customer", trip.customerName)
                HorizontalDivider(Modifier.padding(vertical = 4.dp))
                if (bill != null) {
                    SummaryRow("Distance", "${Fmt.km(bill.km)} × ${Fmt.rate(trip.ratePerKm)} (${Fmt.acLabel(trip.ac)})")
                    SummaryRow("Km charge", Fmt.inr(bill.kmCharge))
                    if (trip.withDriver) SummaryRow("Driver", "${Fmt.inr(trip.driverPerDay)} × ${bill.days} ${if (bill.days == 1) "day" else "days"} = ${Fmt.inr(bill.driverCharge)}")
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 6.dp)) {
                        Text("Total", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = Forest, modifier = Modifier.weight(1f))
                        Text(Fmt.inr(bill.total), fontSize = 26.sp, fontWeight = FontWeight.Bold, color = Forest)
                    }
                    Text("The office may adjust the km to the odometer reading.", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                } else {
                    SummaryRow("Distance", Fmt.km(trip.distanceKm))
                }
            }
        }
        if (bill != null && trip.customerPhone.isNotBlank()) {
            Button(onClick = onShareBill, modifier = Modifier.fillMaxWidth().height(54.dp)) { Text("Send bill to customer on WhatsApp") }
        }
        OutlinedButton(onClick = onDone, modifier = Modifier.fillMaxWidth().height(50.dp)) { Text("Done") }
    }
}

@Composable
private fun SummaryRow(label: String, value: String) {
    Row {
        Text(label, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(0.4f))
        Text(value, color = Forest, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(0.6f))
    }
}
