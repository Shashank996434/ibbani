package com.ibbanitravels.driver

import android.app.Application
import com.ibbanitravels.driver.tracking.TrackingService
import org.osmdroid.config.Configuration
import java.io.File

class DriverApp : Application() {
    override fun onCreate() {
        super.onCreate()
        // OpenStreetMap tiles: the tile servers require an identifying user agent.
        Configuration.getInstance().apply {
            userAgentValue = packageName
            osmdroidBasePath = File(cacheDir, "osmdroid")
            osmdroidTileCache = File(cacheDir, "osmdroid/tiles")
        }
        TrackingService.createChannel(this)
    }
}
