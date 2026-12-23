package com.ibbanitravels.driver.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.ibbanitravels.driver.UiState
import com.ibbanitravels.driver.StartForm
import com.ibbanitravels.driver.data.Assignment
import com.ibbanitravels.driver.data.Fmt
import com.ibbanitravels.driver.data.Trip
import com.ibbanitravels.driver.ui.theme.Amber
import com.ibbanitravels.driver.ui.theme.Cream
import com.ibbanitravels.driver.ui.theme.Forest
import com.ibbanitravels.driver.ui.theme.LiveGreen
import com.ibbanitravels.driver.ui.theme.Moss

@Composable
fun HomeScreen(
    ui: UiState,
    onRefresh: () -> Unit,
    onSignOut: () -> Unit,
    onForm: ((StartForm) -> StartForm) -> Unit,
    onUseAssignment: (Assignment) -> Unit,
    onStart: () -> Unit,
    onOpenTrip: (Trip) -> Unit,
    onBatteryTip: () -> Unit,
) {
    val f = ui.form
    LazyColumn(
        Modifier.fillMaxSize().background(Cream).safeDrawingPadding(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Hi, ${ui.profile?.name?.substringBefore(' ') ?: "driver"}", fontSize = 24.sp, fontWeight = FontWeight.Bold, color = Forest)
                    Text("Ibbani Driver", color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                TextButton(onClick = onRefresh, enabled = !ui.loadingHome) { Text(if (ui.loadingHome) "Loading…" else "Refresh") }
                TextButton(onClick = onSignOut) { Text("Sign out") }
            }
        }

        if (ui.assignments.isNotEmpty()) {
            item { SectionTitle("Your bookings") }
            items(ui.assignments, key = { "a-" + it.bookingId }) { a ->
                AssignmentCard(a, selected = f.bookingId == a.bookingId, onClick = { onUseAssignment(a) })
            }
        }

        item {
            Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface), shape = RoundedCornerShape(18.dp)) {
                Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("Start a trip", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = Forest)
                    if (f.bookingId != null) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text("From booking: ${f.customerName}", color = Moss, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                            TextButton(onClick = { onForm { StartForm() } }) { Text("Clear") }
                        }
                    }

                    Label("Vehicle")
                    if (ui.vehicles.isEmpty()) {
                        Text(if (ui.loadingHome) "Loading vehicles…" else "No vehicles found. Ask the office to add them in the admin panel.", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    ui.vehicles.forEach { v ->
                        val selected = f.vehicleId == v.id
                        Card(
                            onClick = { onForm { it.copy(vehicleId = v.id) } },
                            shape = RoundedCornerShape(14.dp),
                            border = BorderStroke(if (selected) 2.dp else 1.dp, if (selected) Moss else Color(0x22000000)),
                            colors = CardDefaults.cardColors(containerColor = if (selected) Color(0xFFF3F8F4) else Color.White),
                        ) {
                            Column(Modifier.fillMaxWidth().padding(14.dp)) {
                                Text(v.name, fontWeight = FontWeight.Bold, color = Forest)
                                Text("${v.plate} · Non-AC ${Fmt.rate(v.rateNonAc)}/km · AC ${Fmt.rate(v.rateAc)}/km", fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }

                    Label("AC or Non-AC")
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        FilterChip(selected = f.ac == true, onClick = { onForm { it.copy(ac = true) } }, label = { Text("AC") })
                        FilterChip(selected = f.ac == false, onClick = { onForm { it.copy(ac = false) } }, label = { Text("Non-AC") })
                    }

                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text("Driver charge", fontWeight = FontWeight.SemiBold, color = Forest)
                            Text("${Fmt.inr(ui.driverPerDay)} per day added to the bill", fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        Switch(checked = f.withDriver, onCheckedChange = { on -> onForm { it.copy(withDriver = on) } })
                    }

                    OutlinedTextField(
                        value = f.customerName, onValueChange = { v -> onForm { it.copy(customerName = v.take(80)) } },
                        label = { Text("Customer name (optional)") }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = f.customerPhone, onValueChange = { v -> onForm { it.copy(customerPhone = v.take(16)) } },
                        label = { Text("Customer mobile (for the bill)") }, singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                        modifier = Modifier.fillMaxWidth(),
                    )

                    Button(onClick = onStart, enabled = !ui.busy, modifier = Modifier.fillMaxWidth().height(56.dp)) {
                        if (ui.busy) CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
                        else Text("Start trip", fontSize = 18.sp)
                    }
                    Text(
                        "Tip: so tracking never stops with the screen off, set Ibbani Driver to \"Unrestricted\" battery use.",
                        fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.clickable(onClick = onBatteryTip),
                    )
                    TextButton(onClick = onBatteryTip, contentPadding = PaddingValues(0.dp)) { Text("Open battery settings") }
                }
            }
        }

        item { SectionTitle("Recent trips") }
        if (ui.trips.isEmpty()) {
            item { Text(if (ui.loadingHome) "Loading…" else "No trips yet.", color = MaterialTheme.colorScheme.onSurfaceVariant) }
        }
        items(ui.trips, key = { "t-" + it.id }) { t -> TripRow(t, onClick = { onOpenTrip(t) }) }
        item { Spacer(Modifier.height(24.dp)) }
    }
}

@Composable
private fun SectionTitle(text: String) {
    Text(text, fontSize = 18.sp, fontWeight = FontWeight.Bold, color = Forest, modifier = Modifier.padding(top = 6.dp))
}

@Composable
private fun Label(text: String) {
    Text(text, fontWeight = FontWeight.SemiBold, color = Forest)
}

@Composable
private fun AssignmentCard(a: Assignment, selected: Boolean, onClick: () -> Unit) {
    Card(
        onClick = onClick,
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(if (selected) 2.dp else 1.dp, if (selected) Amber else Color(0x22000000)),
        colors = CardDefaults.cardColors(containerColor = Color.White),
    ) {
        Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text("${a.customerName} · ${Fmt.day(a.pickupDate)}", fontWeight = FontWeight.Bold, color = Forest)
            Text("${a.vehicleName} · ${Fmt.acLabel(a.ac)}${if (a.withDriver) " · with driver" else ""}", fontSize = 13.sp)
            Text(a.pickupAddress, fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (a.requests.isNotBlank()) Text("Note: ${a.requests}", fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(if (selected) "Selected — tap Start trip below" else "Tap to use this booking", fontSize = 12.sp, color = Moss, fontWeight = FontWeight.SemiBold)
        }
    }
}

@Composable
private fun TripRow(t: Trip, onClick: () -> Unit) {
    Card(onClick = onClick, shape = RoundedCornerShape(14.dp), colors = CardDefaults.cardColors(containerColor = Color.White)) {
        Row(Modifier.fillMaxWidth().padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("${t.vehicleName} · ${Fmt.acLabel(t.ac)}", fontWeight = FontWeight.Bold, color = Forest)
                Text(
                    Fmt.dateTime(t.startedAtMs) + if (t.customerName.isNotBlank()) " · ${t.customerName}" else "",
                    fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Spacer(Modifier.width(8.dp))
            Column(horizontalAlignment = Alignment.End) {
                if (t.status == "active") {
                    Text("LIVE", color = LiveGreen, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                    Text(Fmt.km(t.distanceKm), fontWeight = FontWeight.Bold, color = Forest)
                } else {
                    Text(t.bill?.let { Fmt.inr(it.total) } ?: "—", fontWeight = FontWeight.Bold, color = Forest)
                    Text(Fmt.km(t.bill?.km ?: t.distanceKm), fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
}
