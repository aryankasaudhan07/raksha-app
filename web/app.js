// Raksha web app — main logic.
import { db } from "./firebase-config.js";
import { collection, addDoc, doc, updateDoc, onSnapshot, serverTimestamp }
  from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

// ---------- tiny helpers ----------
const $ = (id) => document.getElementById(id);
const show = (el, yes) => el.classList.toggle('hidden', !yes);

// ---------- screen navigation (top tabs) ----------
const screens = ['home', 'contacts', 'journey', 'child', 'fakecall', 'decoy', 'help'];
function openScreen(name){
  screens.forEach(s => show($(s), s === name));
  document.querySelectorAll('#nav button').forEach(b =>
    b.classList.toggle('active', b.dataset.screen === name));
  window.scrollTo(0, 0);
}
// Both the bottom nav and the Home quick-action cards use data-screen.
document.querySelectorAll('[data-screen]').forEach(b =>
  b.onclick = () => openScreen(b.dataset.screen));

// ---------- install as an app (PWA) ----------
let deferredPrompt = null;
const installed = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone;
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
if (!installed && isIOS) show($('installCard'), true);   // iOS has no prompt -> show with instructions
window.addEventListener('beforeinstallprompt', (e) => {   // Android/desktop Chrome
  e.preventDefault(); deferredPrompt = e;
  if (!installed) show($('installCard'), true);
});
$('installBtn').onclick = async () => {
  if (deferredPrompt){
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null; show($('installCard'), false);
  } else {
    alert("To install:\n\niPhone (Safari): tap the Share button, then “Add to Home Screen”.\nAndroid (Chrome): open the ⋮ menu, then “Add to Home screen / Install app”.");
  }
};
window.addEventListener('appinstalled', () => show($('installCard'), false));

// ====================================================================
// TRUSTED CONTACTS  (stored on this device in localStorage)
// ====================================================================
const CONTACTS_KEY = 'raksha.contacts';
function loadContacts(){
  try { return JSON.parse(localStorage.getItem(CONTACTS_KEY)) || []; }
  catch { return []; }
}
function saveContacts(list){ localStorage.setItem(CONTACTS_KEY, JSON.stringify(list)); }

function renderContacts(){
  const list = loadContacts();
  const box = $('contactList');
  box.innerHTML = '';
  if (list.length === 0){ box.innerHTML = '<p class="small">No contacts yet. Add at least one below.</p>'; }
  list.forEach((c, i) => {
    const card = document.createElement('div');
    card.className = 'card row';
    card.innerHTML = `<div style="flex:1"><b>${c.name}</b><br><span class="small">${c.phone}</span></div>`;
    const del = document.createElement('button');
    del.className = 'btn ghost'; del.style.width = 'auto'; del.style.margin = '0'; del.textContent = 'Remove';
    del.onclick = () => { const l = loadContacts(); l.splice(i, 1); saveContacts(l); renderContacts(); };
    card.appendChild(del);
    box.appendChild(card);
  });
}
$('addContact').onclick = () => {
  const name = $('cName').value.trim();
  const phone = $('cPhone').value.trim().replace(/[^0-9]/g, '');
  if (!name || phone.length < 10){ alert('Enter a name and a valid phone number.'); return; }
  const l = loadContacts(); l.push({ name, phone }); saveContacts(l);
  $('cName').value = ''; $('cPhone').value = '';
  renderContacts();
};
renderContacts();

// ====================================================================
// LOCATION
// ====================================================================
let lastLat = null, lastLon = null;
function fetchLocation(){
  $('chip').textContent = "Getting location…";
  if (!navigator.geolocation){ $('chip').textContent = "Location not supported"; return; }
  navigator.geolocation.getCurrentPosition(
    (pos) => { lastLat = pos.coords.latitude; lastLon = pos.coords.longitude;
               $('chip').textContent = `Location ready · ${lastLat.toFixed(4)}, ${lastLon.toFixed(4)}`; },
    () => { $('chip').textContent = "Location blocked — allow it in the browser"; },
    { enableHighAccuracy:true, timeout:10000 }
  );
}
fetchLocation();

function mapsLink(){
  if (lastLat == null) return '';
  return `https://maps.google.com/?q=${lastLat},${lastLon}`;
}
function helpMessage(){
  const loc = lastLat != null ? mapsLink() : "location unavailable";
  return `I need help. This is a Raksha emergency alert. My location: ${loc}`;
}

// ====================================================================
// SOS  (trigger -> countdown -> send -> wait -> claimed)
// ====================================================================
const homeViews = { idle: $('idle'), countdown: $('countdown'), sent: $('sent') };
function showHome(view){ for (const k in homeViews) show(homeViews[k], k === view); }

let timer = null, countdownValue = 5, alertUnsub = null, currentAlertId = null;

function startCountdown(){
  fetchLocation();
  countdownValue = 5; $('countNum').textContent = countdownValue; showHome('countdown');
  timer = setInterval(() => {
    countdownValue -= 1;
    if (countdownValue <= 0){ clearInterval(timer); sendAlert(); }
    else $('countNum').textContent = countdownValue;
  }, 1000);
}
function cancelCountdown(){ clearInterval(timer); showHome('idle'); }

// Writes one alert document to Firestore and returns its id. Reused by SOS,
// journey mode and the child module.
async function createAlert(extra){
  const ref = await addDoc(collection(db, 'alerts'), {
    lat: lastLat, lon: lastLon,
    mapsUrl: mapsLink(),
    status: "OPEN",
    source: "web-app",
    contacts: loadContacts(),
    createdAt: serverTimestamp(),
    ...extra
  });
  return ref.id;
}

// Sends an alert AND shows the Home "sent" screen with the live response loop.
async function sendAlert(type = "sos", note = ""){
  openScreen('home');
  $('sentCircle').className = 'circle wait'; $('sentCircle').textContent = '…';
  show($('waitMsg'), true); show($('claimBanner'), false);
  $('locShared').textContent = lastLat != null ? `Location shared: ${lastLat.toFixed(5)}, ${lastLon.toFixed(5)}` : "Location unavailable";
  $('cloudStatus').textContent = "Sending to the cloud…"; $('cloudStatus').className = "statusline";
  showHome('sent');
  try {
    const id = await createAlert({ type, note });
    currentAlertId = id;
    $('evidenceStatus').textContent = '';
    $('cloudStatus').textContent = "Saved to the cloud"; $('cloudStatus').className = "statusline good";
    listenForClaim(id);
  } catch (e) {
    $('cloudStatus').textContent = "Could not reach the cloud ✗ (" + e.message + ")"; $('cloudStatus').className = "statusline";
  }
}

function listenForClaim(id){
  if (alertUnsub) alertUnsub();
  alertUnsub = onSnapshot(doc(db, 'alerts', id), (snap) => {
    const data = snap.data();
    if (data && data.status === 'CLAIMED'){
      const who = data.claimedBy || "A guardian";
      $('sentCircle').className = 'circle done'; $('sentCircle').textContent = '✓';
      show($('waitMsg'), false);
      show($('claimBanner'), true);
      $('claimBanner').innerHTML = `✓ ${who} is responding.<br/>Help is on the way.`;
    }
  });
}
function reset(){ if (alertUnsub){ alertUnsub(); alertUnsub = null; } showHome('idle'); fetchLocation(); }

// WhatsApp / SMS fallback — opens the user's own messaging app, pre-filled.
function firstPhone(){ const l = loadContacts(); return l.length ? l[0].phone : ''; }
$('waBtn').onclick = () => {
  const p = firstPhone();
  const url = `https://wa.me/${p}?text=${encodeURIComponent(helpMessage())}`;
  window.open(url, '_blank');
};
$('smsBtn').onclick = () => {
  const p = firstPhone();
  window.location.href = `sms:${p}?&body=${encodeURIComponent(helpMessage())}`;
};

$('sosBtn').onclick = startCountdown;
$('cancelBtn').onclick = cancelCountdown;
$('resetBtn').onclick = reset;

// ====================================================================
// FAKE CALL  (make the phone "ring" so you have a reason to step away)
// ====================================================================
let ringCtx = null, ringInterval = null, callTimer = null, callSeconds = 0, pendingCall = null;

function startRing(){
  try {
    ringCtx = new (window.AudioContext || window.webkitAudioContext)();
    const playTone = () => {
      if (!ringCtx) return;
      const o = ringCtx.createOscillator(), g = ringCtx.createGain();
      o.frequency.value = 450; o.connect(g); g.connect(ringCtx.destination);
      g.gain.setValueAtTime(0.0001, ringCtx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.25, ringCtx.currentTime + 0.05);
      o.start();
      setTimeout(() => {
        try { g.gain.exponentialRampToValueAtTime(0.0001, ringCtx.currentTime + 0.1); o.stop(ringCtx.currentTime + 0.15); } catch {}
      }, 800);
    };
    playTone(); ringInterval = setInterval(playTone, 2200);
  } catch {}
  if (navigator.vibrate) navigator.vibrate([600, 600, 600, 600, 600]);
}
function stopRing(){
  if (ringInterval){ clearInterval(ringInterval); ringInterval = null; }
  if (ringCtx){ try { ringCtx.close(); } catch {} ringCtx = null; }
  if (navigator.vibrate) navigator.vibrate(0);
}
function triggerFakeCall(delaySec){
  clearTimeout(pendingCall);
  const name = ($('fcName').value || 'Papa').trim();
  pendingCall = setTimeout(() => {
    $('callWho').textContent = name;
    $('callSub').textContent = 'mobile — incoming call…';
    show($('callTimer'), false); show($('incomingBtns'), true); show($('ongoingBtns'), false);
    show($('callOverlay'), true);
    startRing();
  }, delaySec * 1000);
}
function acceptCall(){
  stopRing();
  $('callSub').textContent = 'mobile';
  show($('incomingBtns'), false); show($('ongoingBtns'), true); show($('callTimer'), true);
  callSeconds = 0; $('callTimer').textContent = '00:00';
  callTimer = setInterval(() => {
    callSeconds++;
    const m = String(Math.floor(callSeconds / 60)).padStart(2, '0');
    const s = String(callSeconds % 60).padStart(2, '0');
    $('callTimer').textContent = `${m}:${s}`;
  }, 1000);
}
function endCall(){
  stopRing();
  if (callTimer){ clearInterval(callTimer); callTimer = null; }
  show($('callOverlay'), false);
}
$('fcNow').onclick = () => triggerFakeCall(0);
$('fc10').onclick = () => triggerFakeCall(10);
$('acceptBtn').onclick = acceptCall;
$('declineBtn').onclick = endCall;
$('endBtn').onclick = endCall;

// ====================================================================
// DECOY calculator — set the secret code (the calculator page reads it)
// ====================================================================
const DECOY_KEY = 'raksha.decoyCode';
const DURESS_KEY = 'raksha.duressCode';
$('decoyCode').value = localStorage.getItem(DECOY_KEY) || '7777';
$('duressCode').value = localStorage.getItem(DURESS_KEY) || '9999';
$('saveDecoy').onclick = () => {
  const c = $('decoyCode').value.replace(/[^0-9]/g, '');
  const d = $('duressCode').value.replace(/[^0-9]/g, '');
  if (c.length < 2 || d.length < 2){ alert('Each code needs at least 2 digits.'); return; }
  if (c === d){ alert('The two codes must be different.'); return; }
  localStorage.setItem(DECOY_KEY, c);
  localStorage.setItem(DURESS_KEY, d);
  alert(`Saved. Open code: ${c}  ·  Duress code: ${d}`);
};

// ====================================================================
// JOURNEY MODE  (share + "reached safely?" check-in that auto-alerts)
// ====================================================================
let selectedMins = 30, journeyDeadline = null, journeyTimer = null, journeyWatch = null, inGrace = false, graceLeft = 60;
const jViews = { idle: $('journeyIdle'), active: $('journeyActive') };
function showJourney(v){ for (const k in jViews) show(jViews[k], k === v); }
function fmtMMSS(sec){ const m = String(Math.floor(sec/60)).padStart(2,'0'); const s = String(sec%60).padStart(2,'0'); return `${m}:${s}`; }

document.querySelectorAll('.jdur').forEach(b => b.onclick = () => {
  selectedMins = parseInt(b.dataset.m, 10);
  $('jdurSel').textContent = `Selected: ${selectedMins} min`;
  document.querySelectorAll('.jdur').forEach(x => x.classList.toggle('primary', x === b));
});

function startJourney(){
  journeyDeadline = Date.now() + selectedMins * 60000;
  inGrace = false;
  if (navigator.geolocation){
    journeyWatch = navigator.geolocation.watchPosition(
      (p) => { lastLat = p.coords.latitude; lastLon = p.coords.longitude;
               $('chip').textContent = `Location ready · ${lastLat.toFixed(4)}, ${lastLon.toFixed(4)}`; },
      () => {}, { enableHighAccuracy:true }
    );
  }
  showJourney('active');
  journeyTimer = setInterval(tickJourney, 1000);
  tickJourney();
}
function tickJourney(){
  if (!inGrace){
    const rem = Math.max(0, Math.round((journeyDeadline - Date.now()) / 1000));
    $('journeyCountdown').className = 'circle wait'; $('journeyCountdown').style.fontSize = '40px';
    $('journeyCountdown').textContent = fmtMMSS(rem);
    $('journeyMsg').innerHTML = "Journey active — your location is being shared.<br/>Tap “reached safely” before the timer ends.";
    if (rem <= 0){ inGrace = true; graceLeft = 60; }
  } else {
    graceLeft -= 1;
    $('journeyCountdown').className = 'circle done'; $('journeyCountdown').style.background = '#D32F2F';
    $('journeyCountdown').textContent = graceLeft + 's';
    $('journeyMsg').innerHTML = "<b>Time's up!</b> Tap “reached safely”, or we alert your contacts.";
    if (graceLeft <= 0){ stopJourney(); sendAlert('journey', 'Missed the safe-arrival check-in'); }
  }
}
function stopJourney(){
  if (journeyTimer){ clearInterval(journeyTimer); journeyTimer = null; }
  if (journeyWatch != null && navigator.geolocation){ navigator.geolocation.clearWatch(journeyWatch); journeyWatch = null; }
  inGrace = false;
  $('journeyCountdown').style.background = '';
  showJourney('idle');
}
$('startJourney').onclick = startJourney;
$('reachedBtn').onclick = () => { stopJourney(); alert('Great — journey ended. Stay safe!'); };
$('cancelJourney').onclick = stopJourney;

// ====================================================================
// CHILD MODULE
// ====================================================================
$('childSos').onclick = () => sendAlert('child', 'Child SOS');
$('childSafe').onclick = () => {
  const p = firstPhone();
  const url = `https://wa.me/${p}?text=${encodeURIComponent("I reached safely 🙂 (sent from Raksha)")}`;
  window.open(url, '_blank');
};

const CHILD_KEY = 'raksha.child';
function loadChild(){ try { return JSON.parse(localStorage.getItem(CHILD_KEY)) || {}; } catch { return {}; } }
(function initChild(){
  const c = loadChild();
  $('childName').value = c.name || ''; $('childAge').value = c.age || ''; $('childDetails').value = c.details || '';
})();
$('saveChild').onclick = () => {
  localStorage.setItem(CHILD_KEY, JSON.stringify({
    name: $('childName').value.trim(), age: $('childAge').value.trim(), details: $('childDetails').value.trim()
  }));
  alert('Child details saved on this device.');
};
$('reportMissing').onclick = async () => {
  const c = loadChild();
  if (!c.name){ alert('Save the child details first.'); return; }
  const note = `MISSING CHILD: ${c.name}, age ${c.age || '?'}. ${c.details || ''}`;
  fetchLocation();
  try { await createAlert({ type: 'missing', note }); } catch {}
  const msg = `${note}. Last known location: ${mapsLink() || 'unavailable'}. Please help.`;
  const p = firstPhone();
  window.open(`https://wa.me/${p}?text=${encodeURIComponent(msg)}`, '_blank');
  alert('Alert created and message opened. You can also tap "Call Childline 1098".');
};

// initialise the default journey duration label
$('jdurSel').textContent = `Selected: ${selectedMins} min`;

// ====================================================================
// SHAKE TO TRIGGER
// ====================================================================
let shakeOn = false, shakeHandler = null, lastShake = 0;
let shakeHits = 0, lastHit = 0, lastMag = null;
const JOLT = 20;        // how hard one back-and-forth must be (m/s^2 change)
const NEEDED = 6;       // how many hard jolts in a row are required
const WINDOW = 1400;    // they must happen within this rolling window (ms)
function onMotion(e){
  const a = e.accelerationIncludingGravity; if (!a) return;
  const mag = Math.hypot(a.x || 0, a.y || 0, a.z || 0);
  if (lastMag === null){ lastMag = mag; return; }
  const delta = Math.abs(mag - lastMag);   // sudden change = a real jolt
  lastMag = mag;
  const now = Date.now();
  if (delta > JOLT){
    if (now - lastHit > WINDOW) shakeHits = 0;   // too slow -> start over
    shakeHits++; lastHit = now;
    if (shakeHits >= NEEDED && now - lastShake > 3000){
      lastShake = now; shakeHits = 0;
      openScreen('home'); startCountdown();      // vigorous shake confirmed
    }
  }
}
async function toggleShake(){
  if (shakeOn){
    window.removeEventListener('devicemotion', shakeHandler);
    shakeOn = false; $('shakeToggle').textContent = 'Enable shake-to-SOS: OFF';
    return;
  }
  // iOS needs explicit permission, requested from a user tap.
  try {
    if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function'){
      const res = await DeviceMotionEvent.requestPermission();
      if (res !== 'granted'){ alert('Motion access denied.'); return; }
    }
  } catch {}
  shakeHandler = onMotion;
  window.addEventListener('devicemotion', shakeHandler);
  shakeOn = true; $('shakeToggle').textContent = 'Enable shake-to-SOS: ON';
}
$('shakeToggle').onclick = toggleShake;

// ====================================================================
// EVIDENCE CAPTURE (photo -> Firebase Storage -> attached to the alert)
// ====================================================================
$('evidenceBtn').onclick = async () => {
  if (!currentAlertId){ $('evidenceStatus').textContent = 'Send an alert first.'; return; }
  const video = $('evVideo'), canvas = $('evCanvas');
  $('evidenceStatus').textContent = 'Opening camera…'; $('evidenceStatus').className = 'statusline';
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
  } catch (e){ $('evidenceStatus').textContent = 'Camera blocked: ' + e.message; return; }
  video.srcObject = stream;
  await new Promise(r => { video.onloadedmetadata = () => { video.play(); r(); }; });
  await new Promise(r => setTimeout(r, 600)); // let it focus

  // Downscale so the photo fits inside a Firestore document (free plan, no Storage needed).
  const maxDim = 640;
  const vw = video.videoWidth || 640, vh = video.videoHeight || 480;
  const scale = Math.min(1, maxDim / Math.max(vw, vh));
  canvas.width = Math.round(vw * scale); canvas.height = Math.round(vh * scale);
  canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
  stream.getTracks().forEach(t => t.stop());

  $('evidenceStatus').textContent = 'Saving evidence…';
  try {
    const dataUrl = canvas.toDataURL('image/jpeg', 0.5);   // compressed JPEG as a data URL
    if (dataUrl.length > 950000){ throw new Error('photo too large'); }
    await updateDoc(doc(db, 'alerts', currentAlertId), { evidencePhoto: dataUrl, evidenceAt: serverTimestamp() });
    $('evidenceStatus').textContent = 'Evidence attached ✓'; $('evidenceStatus').className = 'statusline good';
  } catch (e){
    $('evidenceStatus').textContent = 'Could not save evidence: ' + e.message; $('evidenceStatus').className = 'statusline';
  }
};
