package com.ibbanitravels.driver.ui

import android.graphics.Paint
import android.graphics.drawable.GradientDrawable
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.ibbanitravels.driver.data.TrackPoint
import org.osmdroid.tileprovider.tilesource.TileSourceFactory
import org.osmdroid.util.BoundingBox
import org.osmdroid.util.GeoPoint
import org.osmdroid.views.CustomZoomButtonsController
import org.osmdroid.views.MapView
import org.osmdroid.views.overlay.Marker
import org.osmdroid.views.overlay.Polyline

private const val ROUTE_BLUE = 0xFF1E6FFF.toInt()
private val SAGAR = GeoPoint(14.1667, 75.0333)

/**
 * OpenStreetMap view showing the route as a blue line.
 * [follow] keeps the map centred on the latest point (live trip); otherwise the whole route is fitted once.
 */
@Composable
fun RouteMap(points: List<TrackPoint>, follow: Boolean, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle

    val holder = remember {
        val map = MapView(context).apply {
            setTileSource(TileSourceFactory.MAPNIK)
            setMultiTouchControls(true)
            zoomController.setVisibility(CustomZoomButtonsController.Visibility.NEVER)
            isTilesScaledToDpi = true
            controller.setZoom(14.0)
            controller.setCenter(SAGAR)
        }
        val line = Polyline(map).apply {
            outlinePaint.color = ROUTE_BLUE
            outlinePaint.strokeWidth = 14f
            outlinePaint.strokeCap = Paint.Cap.ROUND
            outlinePaint.strokeJoin = Paint.Join.ROUND
            outlinePaint.isAntiAlias = true
        }
        fun dot(color: Int) = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(color)
            setStroke(6, android.graphics.Color.WHITE)
            setSize(44, 44)
        }
        val start = Marker(map).apply {
            setAnchor(Marker.ANCHOR_CENTER, Marker.ANCHOR_CENTER)
            icon = dot(0xFF2F9E62.toInt())
            infoWindow = null
        }
        val current = Marker(map).apply {
            setAnchor(Marker.ANCHOR_CENTER, Marker.ANCHOR_CENTER)
            icon = dot(if (follow) ROUTE_BLUE else 0xFFC0392B.toInt())
            infoWindow = null
        }
        map.overlays.add(line)
        MapHolder(map, line, start, current)
    }

    DisposableEffect(lifecycle) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_RESUME -> holder.map.onResume()
                Lifecycle.Event.ON_PAUSE -> holder.map.onPause()
                else -> Unit
            }
        }
        lifecycle.addObserver(observer)
        onDispose {
            lifecycle.removeObserver(observer)
            holder.map.onDetach()
        }
    }

    AndroidView(factory = { holder.map }, modifier = modifier, update = { map ->
        val geo = points.map { GeoPoint(it.lat, it.lng) }
        holder.line.setPoints(geo)
        if (geo.isNotEmpty()) {
            holder.start.position = geo.first()
            holder.current.position = geo.last()
            if (!map.overlays.contains(holder.start)) map.overlays.add(holder.start)
            if (!map.overlays.contains(holder.current)) map.overlays.add(holder.current)
            if (follow) {
                if (!holder.zoomedIn) {
                    map.controller.setZoom(17.0)
                    holder.zoomedIn = true
                }
                map.controller.animateTo(geo.last())
            } else if (!holder.fitted) {
                holder.fitted = true
                map.post {
                    if (geo.size == 1) map.controller.setCenter(geo.first())
                    else map.zoomToBoundingBox(BoundingBox.fromGeoPoints(geo), false, 80)
                }
            }
        }
        map.invalidate()
    })
}

private class MapHolder(val map: MapView, val line: Polyline, val start: Marker, val current: Marker) {
    var fitted = false
    var zoomedIn = false
}
