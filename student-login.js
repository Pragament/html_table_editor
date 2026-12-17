// Optional shared student sign-in. The spreadsheet never depends on this file.
import { createStudentSso } from './student-sso.js';

const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
const sso = createStudentSso({
  // Open the app with "localhost" during development: the SSO cookie is not shared with 127.0.0.1.
  baseUrl: isLocal ? 'http://localhost:3001' : 'https://sso.technikh.com',
  appId: 'sheetstudio',
});

const $ = (id) => document.getElementById(id);
const openButton = $('studentLoginButton');
const dialog = $('studentLoginDialog');
const form = $('studentLoginForm');
const account = $('studentAccount');
const pin = $('studentPin');
const showPin = $('studentPinToggle');
const admission = $('studentAdmission');
const phone = $('studentPhone');
const showPhone = $('studentPhoneToggle');
const message = $('studentLoginMessage');
const submitButton = $('studentLoginSubmit');
const signOutButton = $('studentSignOut');

// The PIN identifies the school, not the student, so it is remembered on this device after a
// successful sign-in, as in Slide Studio and HTML Studio. Phone and admission numbers never are.
const PIN_KEY = 'sheetstudio-school-pin';
function storedPin() {
  try { return localStorage.getItem(PIN_KEY) || ''; } catch { return ''; }
}
function rememberPin(value) {
  try {
    if (value) localStorage.setItem(PIN_KEY, value);
    else localStorage.removeItem(PIN_KEY);
  } catch { /* storage is blocked: ask for the PIN next time */ }
}

let student = null;
let busy = false;
// Increases on every request, so a slow older response cannot replace a newer one.
let latest = 0;

function showMessage(text, isError = false) {
  message.textContent = text;
  message.classList.toggle('error', isError);
}

function setStudent(session) {
  student = session ? session.student : null;
  openButton.textContent = student ? `👤 ${student.name}` : '👤 Student sign in';
  $('studentLoginTitle').textContent = student ? 'You are signed in' : 'Student sign in';
  $('studentName').textContent = student ? student.name : '';
  form.hidden = Boolean(student);
  account.hidden = !student;
}

function setBusy(value) {
  busy = value;
  for (const control of [pin, showPin, admission, phone, showPhone, submitButton, signOutButton]) control.disabled = value;
}

function setVisible(input, toggle, visible) {
  input.type = visible ? 'text' : 'password';
  toggle.textContent = visible ? 'Hide' : 'Show';
  toggle.setAttribute('aria-pressed', String(visible));
}

function hidePhone() {
  phone.value = '';
  setVisible(phone, showPhone, false);
}

// Runs on load and on window focus, so signing in or out in another app is noticed here.
async function restore() {
  if (busy) return;
  const request = ++latest;
  try {
    const session = await sso.restore();
    if (request === latest) setStudent(session);
  } catch (error) {
    // 401 means guest. For anything else (offline, server asleep) keep what is shown.
    if (request === latest && error.status === 401) setStudent(null);
  }
}

openButton.addEventListener('click', () => {
  showMessage('');
  pin.value = storedPin();
  dialog.showModal();
  if (!student) (pin.value ? admission : pin).focus();
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (busy) return;
  const request = ++latest;
  const schoolPin = pin.value.trim();
  const details = [admission.value, phone.value, schoolPin];
  setBusy(true);
  showMessage('Checking your details. This can take a minute the first time…');
  try {
    const session = await sso.login(...details);
    if (request !== latest) return;
    rememberPin(schoolPin);
    setStudent(session);
    admission.value = '';
    showMessage('You are also signed in to Slide Studio and HTML Studio.');
  } catch (error) {
    // Forget a remembered PIN that no longer works, so the next try starts clean.
    if (error.code === 'SCHOOL_PIN_REJECTED' && schoolPin === storedPin()) rememberPin('');
    if (request === latest) showMessage(error.message, true);
  } finally {
    hidePhone();
    setBusy(false);
  }
});

signOutButton.addEventListener('click', async () => {
  if (busy) return;
  latest++;
  setBusy(true);
  showMessage('Signing out…');
  try {
    await sso.logout();
    setStudent(null);
    showMessage('Signed out of all your apps. Your spreadsheet is still here.');
  } catch (error) {
    if (error.status === 401) {
      setStudent(null);
      showMessage('You are signed out.');
    } else {
      showMessage(error.message, true);
    }
  } finally {
    setBusy(false);
  }
});

showPhone.addEventListener('click', () => {
  setVisible(phone, showPhone, phone.type === 'password');
});
showPin.addEventListener('click', () => {
  setVisible(pin, showPin, pin.type === 'password');
});

$('studentLoginClose').addEventListener('click', () => dialog.close());
dialog.addEventListener('close', () => {
  admission.value = '';
  hidePhone();
  setVisible(pin, showPin, false);
});
// The spreadsheet listens for keys on the whole document; keep typing in this dialog out of the cells.
dialog.addEventListener('keydown', (event) => event.stopPropagation());

setStudent(null);
openButton.hidden = false;
window.addEventListener('focus', restore);
restore();
