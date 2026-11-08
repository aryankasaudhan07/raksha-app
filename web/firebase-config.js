// Shared Firebase setup for the whole Raksha web app.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import { getStorage } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-storage.js";

const firebaseConfig = {
  apiKey: "AIzaSyB1Hwb5mxokygncbdn3e83wgC2kgT5uMv4",
  authDomain: "raksha-cb15f.firebaseapp.com",
  projectId: "raksha-cb15f",
  storageBucket: "raksha-cb15f.firebasestorage.app",
  messagingSenderId: "180502804817",
  appId: "1:180502804817:web:c39a6e27d496533e633b70"
};

export const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const storage = getStorage(app);
