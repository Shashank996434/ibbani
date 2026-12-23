package com.ibbanitravels.driver

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.location.LocationManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.getValue
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.ibbanitravels.driver.data.Fmt
import com.ibbanitravels.driver.data.Trip
import com.ibbanitravels.driver.ui.screens.HomeScreen
import com.ibbanitravels.driver.ui.screens.LoadingScreen
import com.ibbanitravels.driver.ui.screens.LoginScreen
import com.ibbanitravels.driver.ui.screens.SummaryScreen
import com.ibbanitravels.driver.ui.screens.TripScreen
import com.ibbanitravels.driver.ui.theme.IbbaniTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            IbbaniTheme {
                val vm: AppViewModel = viewModel()
                val ui by vm.ui.collectAsStateWithLifecycle()
                val track by vm.track.collectAsStateWithLifecycle()

                val permissions = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { result ->
                    val location = result[Manifest.permission.ACCESS_FINE_LOCATION] == true || result[Manifest.permission.ACCESS_COARSE_LOCATION] == true
                    if (location) startIfLocationOn(vm)
                    else vm.showError("Location permission is needed to record the trip. Allow it in Settings → Apps → Ibbani Driver → Permissions.")
                }

                when (ui.screen) {
                    Screen.Loading -> LoadingScreen()
                    Screen.Login -> LoginScreen(busy = ui.busy, error = ui.error, onSignIn = vm::signIn)
                    Screen.Home -> HomeScreen(
                        ui = ui,
                        onRefresh = vm::refreshHome,
                        onSignOut = vm::signOut,
                        onForm = vm::updateForm,
                        onUseAssignment = vm::useAssignment,
                        onStart = {
                            val problem = vm.formProblem()
                            if (problem != null) vm.showError(problem)
                            else if (hasLocationPermission()) startIfLocationOn(vm)
                            else permissions.launch(requiredPermissions())
                        },
                        onOpenTrip = vm::openTrip,
                        onBatteryTip = ::openBatterySettings,
                    )
                    Screen.Trip -> TripScreen(track = track, busy = ui.busy, onEnd = vm::endTrip, onResume = {
                        if (hasLocationPermission()) vm.resumeTracking() else permissions.launch(requiredPermissions())
                    })
                    Screen.Summary -> ui.summary?.let { trip ->
                        SummaryScreen(trip = trip, route = ui.summaryRoute, onShareBill = { shareBill(trip) }, onDone = vm::closeSummary)
                    }
                }

                // Errors on screens other than login are shown as a dialog.
                val error = ui.error
                if (error != null && ui.screen != Screen.Login) {
                    AlertDialog(
                        onDismissRequest = vm::dismissError,
                        text = { Text(error) },
                        confirmButton = { TextButton(onClick = vm::dismissError) { Text("OK") } },
                    )
                }
            }
        }
    }

    private fun requiredPermissions(): Array<String> = buildList {
        add(Manifest.permission.ACCESS_FINE_LOCATION)
        add(Manifest.permission.ACCESS_COARSE_LOCATION)
        if (Build.VERSION.SDK_INT >= 33) add(Manifest.permission.POST_NOTIFICATIONS)
    }.toTypedArray()

    private fun hasLocationPermission() =
        ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED

    private fun startIfLocationOn(vm: AppViewModel) {
        val lm = getSystemService(LocationManager::class.java)
        if (!LocationManagerCompat.isLocationEnabled(lm)) {
            vm.showError("Turn on Location (GPS) on the phone, then tap Start trip again.")
            startActivity(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS))
            return
        }
        vm.startTrip()
    }

    private fun openBatterySettings() {
        val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null))
        runCatching { startActivity(intent) }
    }

    private fun shareBill(trip: Trip) {
        val bill = trip.bill ?: return
        val lines = buildList {
            add("Ibbani Travels — trip bill")
            add("${trip.vehicleName} (${trip.plate}) · ${Fmt.acLabel(trip.ac)}")
            add("${Fmt.dateTime(trip.startedAtMs)} → ${trip.endedAtMs?.let(Fmt::dateTime) ?: ""}")
            add("Distance: ${Fmt.km(bill.km)} × ${Fmt.rate(trip.ratePerKm)} = ${Fmt.inr(bill.kmCharge)}")
            if (trip.withDriver) add("Driver: ${Fmt.inr(trip.driverPerDay)} × ${bill.days} ${if (bill.days == 1) "day" else "days"} = ${Fmt.inr(bill.driverCharge)}")
            add("Total: ${Fmt.inr(bill.total)}")
            add("Thank you for travelling with us!")
        }
        val url = "https://wa.me/${Fmt.waNumber(trip.customerPhone)}?text=${Uri.encode(lines.joinToString("\n"))}"
        runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
    }
}
