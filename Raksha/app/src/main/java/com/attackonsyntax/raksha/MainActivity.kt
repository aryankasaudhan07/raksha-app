package com.attackonsyntax.raksha

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.attackonsyntax.raksha.ui.theme.RakshaTheme
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.CancellationTokenSource
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.ListenerRegistration
import kotlinx.coroutines.delay

// ---- Raksha brand colours (Indian flag palette) ----
private val Navy = Color(0xFF0B1F4D)
private val Saffron = Color(0xFFD9661A)
private val Green = Color(0xFF138808)
private val AlertRed = Color(0xFFD32F2F)
private val Ice = Color(0xFFEAF0F6)
private val Grey = Color(0xFF5A6472)

private enum class SosState { IDLE, COUNTDOWN, SENT }

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            RakshaTheme {
                Scaffold(modifier = Modifier.fillMaxSize()) { innerPadding ->
                    SosScreen(modifier = Modifier.padding(innerPadding))
                }
            }
        }
    }
}

// Asks Android for the current GPS location. We only call this once we have permission.
@SuppressLint("MissingPermission")
private fun requestLocation(
    context: Context,
    onResult: (Double, Double) -> Unit,
    onFail: () -> Unit
) {
    val client = LocationServices.getFusedLocationProviderClient(context)
    val cts = CancellationTokenSource()
    client.getCurrentLocation(Priority.PRIORITY_HIGH_ACCURACY, cts.token)
        .addOnSuccessListener { loc ->
            if (loc != null) onResult(loc.latitude, loc.longitude) else onFail()
        }
        .addOnFailureListener { onFail() }
}

// Saves the alert (location + time) to the "alerts" collection in Cloud Firestore.
// This is the alert actually LEAVING the phone — the start of the response loop.
// onDone returns the new document's ID (or null if it failed) so we can listen to it.
private fun sendAlert(lat: Double?, lon: Double?, onDone: (String?) -> Unit) {
    val db = FirebaseFirestore.getInstance()
    val alert = hashMapOf(
        "lat" to lat,
        "lon" to lon,
        "status" to "OPEN",
        "source" to "android-app",
        "createdAt" to FieldValue.serverTimestamp()   // the server fills in the exact time
    )
    db.collection("alerts").add(alert)
        .addOnSuccessListener { ref -> onDone(ref.id) }
        .addOnFailureListener { onDone(null) }
}

@Composable
fun SosScreen(modifier: Modifier = Modifier) {
    val context = LocalContext.current

    var state by remember { mutableStateOf(SosState.IDLE) }
    var secondsLeft by remember { mutableIntStateOf(5) }
    // Text that shows the current location (or a status message).
    var locationText by remember { mutableStateOf("Getting location…") }
    // The actual latitude/longitude numbers we send with the alert.
    var lastLat by remember { mutableStateOf<Double?>(null) }
    var lastLon by remember { mutableStateOf<Double?>(null) }
    // Message shown on the "sent" screen about whether it saved to the cloud.
    var alertStatus by remember { mutableStateOf("") }
    // The ID of the alert we just sent (so we can watch it for a guardian's response).
    var alertId by remember { mutableStateOf<String?>(null) }
    // The name of the guardian who claimed the alert (null until someone does).
    var claimedBy by remember { mutableStateOf<String?>(null) }

    // Listen to OUR alert document. The moment a guardian taps "I've got this"
    // on the dashboard, Firestore pushes the change here and we show the confirmation.
    DisposableEffect(alertId) {
        val id = alertId
        var registration: ListenerRegistration? = null
        if (id != null) {
            registration = FirebaseFirestore.getInstance()
                .collection("alerts").document(id)
                .addSnapshotListener { snap, _ ->
                    if (snap != null && snap.getString("status") == "CLAIMED") {
                        claimedBy = snap.getString("claimedBy") ?: "A guardian"
                    }
                }
        }
        onDispose { registration?.remove() }   // stop listening when we reset
    }

    // A reusable way to fetch the location and update the screen.
    fun fetch() {
        locationText = "Getting location…"
        requestLocation(
            context,
            onResult = { lat, lon ->
                lastLat = lat
                lastLon = lon
                locationText = "%.5f, %.5f".format(lat, lon)
            },
            onFail = { locationText = "Location unavailable — set it in the emulator (··· → Location)" }
        )
    }

    // This "launcher" shows the Android permission pop-up and tells us the answer.
    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) fetch() else locationText = "Location permission denied"
    }

    // When the screen first appears: if we already have permission, fetch; else ask.
    LaunchedEffect(Unit) {
        val granted = ContextCompat.checkSelfPermission(
            context, Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        if (granted) fetch() else permissionLauncher.launch(Manifest.permission.ACCESS_FINE_LOCATION)
    }

    // Count down from 5 when SOS is pressed, then mark the alert as "sent".
    LaunchedEffect(state) {
        if (state == SosState.COUNTDOWN) {
            secondsLeft = 5
            while (secondsLeft > 0) {
                delay(1000)
                secondsLeft -= 1
            }
            // Countdown finished (not cancelled) -> send the alert to the cloud.
            alertStatus = "Sending to the cloud…"
            claimedBy = null
            sendAlert(lastLat, lastLon) { id ->
                if (id != null) {
                    alertId = id                      // start listening for a guardian's response
                    alertStatus = "Saved to the cloud ✓"
                } else {
                    alertStatus = "Could not reach the cloud ✗"
                }
            }
            state = SosState.SENT
        }
    }

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(Color.White)
            .padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Top
    ) {
        Spacer(Modifier.height(16.dp))
        Text("RAKSHA", color = Navy, fontSize = 34.sp, fontWeight = FontWeight.Bold)
        Text(
            "Help, even when you can't ask for it.",
            color = Green, fontSize = 14.sp, fontWeight = FontWeight.SemiBold
        )

        Spacer(Modifier.height(12.dp))
        // Location chip — visible on every state.
        Box(
            modifier = Modifier
                .clip(RoundedCornerShape(10.dp))
                .background(Ice)
                .padding(horizontal = 14.dp, vertical = 8.dp)
        ) {
            Text("📍  $locationText", color = Navy, fontSize = 13.sp)
        }

        Spacer(Modifier.height(36.dp))

        when (state) {
            SosState.IDLE -> IdleView(onTrigger = {
                fetch()                 // grab a fresh location at the moment of the alert
                state = SosState.COUNTDOWN
            })
            SosState.COUNTDOWN -> CountdownView(
                secondsLeft = secondsLeft,
                onCancel = { state = SosState.IDLE }
            )
            SosState.SENT -> SentView(
                locationText = locationText,
                alertStatus = alertStatus,
                claimedBy = claimedBy,
                onReset = {
                    alertId = null          // stops the listener
                    claimedBy = null
                    state = SosState.IDLE
                }
            )
        }
    }
}

@Composable
private fun IdleView(onTrigger: () -> Unit) {
    Box(
        modifier = Modifier
            .size(220.dp)
            .clip(CircleShape)
            .background(AlertRed)
            .clickable { onTrigger() },
        contentAlignment = Alignment.Center
    ) {
        Text("SOS", color = Color.White, fontSize = 56.sp, fontWeight = FontWeight.Bold)
    }
    Spacer(Modifier.height(28.dp))
    Text(
        "Tap SOS to send an alert.\nYou'll get 5 seconds to cancel.",
        color = Grey, fontSize = 15.sp, textAlign = TextAlign.Center
    )
}

@Composable
private fun CountdownView(secondsLeft: Int, onCancel: () -> Unit) {
    Box(
        modifier = Modifier
            .size(220.dp)
            .clip(CircleShape)
            .background(Saffron),
        contentAlignment = Alignment.Center
    ) {
        Text("$secondsLeft", color = Color.White, fontSize = 88.sp, fontWeight = FontWeight.Bold)
    }
    Spacer(Modifier.height(28.dp))
    Text("Sending alert…", color = Navy, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
    Spacer(Modifier.height(16.dp))
    Button(
        onClick = onCancel,
        colors = ButtonDefaults.buttonColors(containerColor = Navy),
        shape = RoundedCornerShape(14.dp),
        modifier = Modifier.fillMaxWidth().height(56.dp)
    ) {
        Text("I'm safe — Cancel", color = Color.White, fontSize = 17.sp)
    }
}

@Composable
private fun SentView(
    locationText: String,
    alertStatus: String,
    claimedBy: String?,
    onReset: () -> Unit
) {
    val claimed = claimedBy != null
    Box(
        modifier = Modifier
            .size(220.dp)
            .clip(CircleShape)
            .background(if (claimed) Green else Saffron),
        contentAlignment = Alignment.Center
    ) {
        Text(if (claimed) "✓" else "…", color = Color.White, fontSize = 96.sp, fontWeight = FontWeight.Bold)
    }
    Spacer(Modifier.height(24.dp))

    if (claimed) {
        // A guardian has responded — this is the private confirmation to the victim.
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(14.dp))
                .background(Green)
                .padding(18.dp),
            contentAlignment = Alignment.Center
        ) {
            Text(
                "✓ $claimedBy is responding.\nHelp is on the way.",
                color = Color.White, fontSize = 19.sp, fontWeight = FontWeight.Bold,
                textAlign = TextAlign.Center
            )
        }
    } else {
        Text("Alert sent.", color = Navy, fontSize = 20.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(6.dp))
        Text(
            "Waiting for a guardian to respond…",
            color = Grey, fontSize = 15.sp, textAlign = TextAlign.Center
        )
    }

    Spacer(Modifier.height(12.dp))
    Text("Location shared:  $locationText", color = Navy, fontSize = 13.sp, textAlign = TextAlign.Center)
    Spacer(Modifier.height(4.dp))
    Text(
        alertStatus,
        color = if (alertStatus.endsWith("✓")) Green else Grey,
        fontSize = 13.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center
    )
    Spacer(Modifier.height(18.dp))
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(14.dp))
            .background(Ice)
            .clickable { onReset() }
            .padding(horizontal = 24.dp, vertical = 12.dp)
    ) {
        Text("Reset", color = Navy, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
    }
}
