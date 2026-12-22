// Optional shared student sign-in. The spreadsheet never depends on this file.
// Same sign-in as Slide Studio and HTML Studio: school PIN, then a class PIN (with phone) or the
// student's own password. student-sso.js and student-password.js are unchanged shared copies.
import { createStudentSso } from './student-sso.js';
import { openPasswordDialog } from './student-password.js';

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
const forgetPinButton = $('studentPinForget');
const admission = $('studentAdmission');
const classPin = $('studentClassPin');
const phone = $('studentPhone');
const showPhone = $('studentPhoneToggle');
const password = $('studentPassword');
const showPassword = $('studentPasswordToggle');
const message = $('studentLoginMessage');
const submitButton = $('studentLoginSubmit');
const signOutButton = $('studentSignOut');
const setPasswordButtons = [$('studentSetPassword'), $('studentAccountSetPassword')];
const methodInputs = [...document.querySelectorAll('input[name="studentMethod"]')];

// The PIN identifies the school, not the student, so it is remembered on this device after a
// successful sign-in, as in Slide Studio and HTML Studio. Phone, class PIN and password never are.
const PIN_KEY = 'sheetstudio-school-pin';
function storedPin() {
  try { return localStorage.getItem(PIN_KEY) || ''; } catch { return ''; }
}
function rememberPin(value) {
  try {
    if (value) localStorage.setItem(PIN_KEY, value);
    else localStorage.removeItem(PIN_KEY);
  } catch { /* storage is blocked: ask for the PIN next time */ }
  forgetPinButton.hidden = !storedPin();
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
  // Only schools with class PINs and passwords report mustSetPassword.
  $('studentMustSetPassword').hidden = !session?.mustSetPassword;
  form.hidden = Boolean(student);
  account.hidden = !student;
}

const method = () => methodInputs.find((input) => input.checked)?.value || 'class_pin';
function showMethod() {
  const byPassword = method() === 'password';
  $('studentPasswordFields').hidden = !byPassword;
  $('studentClassPinFields').hidden = byPassword;
}

function setBusy(value) {
  busy = value;
  for (const control of [pin, showPin, admission, classPin, phone, showPhone, password, showPassword,
    submitButton, signOutButton, ...setPasswordButtons, ...methodInputs]) control.disabled = value;
}

function setVisible(input, toggle, visible) {
  input.type = visible ? 'text' : 'password';
  toggle.textContent = visible ? 'Hide' : 'Show';
  toggle.setAttribute('aria-pressed', String(visible));
}

// Never keep the phone number, class PIN or password around.
function clearSecrets() {
  for (const input of [phone, classPin, password]) input.value = '';
  setVisible(phone, showPhone, false);
  setVisible(password, showPassword, false);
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

function signedIn(session, schoolPin) {
  rememberPin(schoolPin);
  setStudent(session);
  admission.value = '';
  showMessage('You are also signed in to Slide Studio and HTML Studio.');
}

openButton.addEventListener('click', () => {
  showMessage('');
  pin.value = storedPin();
  forgetPinButton.hidden = !pin.value;
  showMethod();
  dialog.showModal();
  if (!student) (pin.value ? admission : pin).focus();
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (busy) return;
  const schoolPin = pin.value.trim();
  const admissionNumber = admission.value.trim();
  const byPassword = method() === 'password';
  if (!schoolPin) { showMessage('Enter your school PIN.', true); pin.focus(); return; }
  if (!admissionNumber || !(byPassword ? password.value : phone.value.trim())) {
    showMessage(byPassword ? 'Enter your admission number and password.' : 'Enter your admission number and phone number.', true);
    return;
  }
  const request = ++latest;
  setBusy(true);
  showMessage('Checking your details. This can take a minute the first time…');
  try {
    const session = byPassword
      ? await sso.loginWithPassword({ admission: admissionNumber, password: password.value, pin: schoolPin })
      : await sso.loginWithClassPin({ admission: admissionNumber, phone: phone.value.trim(), classPin: classPin.value.trim(), pin: schoolPin });
    if (request === latest) signedIn(session, schoolPin);
  } catch (error) {
    // Forget a remembered PIN that no longer works, so the next try starts clean.
    if (error.code === 'SCHOOL_PIN_REJECTED' && schoolPin === storedPin()) rememberPin('');
    if (request === latest) showMessage(error.message, true);
  } finally {
    clearSecrets();
    setBusy(false);
  }
});

// "Set or change my password": the shared dialog asks for the class PIN, admission number and phone.
function setPassword() {
  if (busy) return;
  const fromForm = !student;
  const passwordDialog = openPasswordDialog({
    sso,
    pin: (fromForm && pin.value.trim()) || storedPin(),
    admission: fromForm ? admission.value.trim() : '',
    onSignedIn(session, schoolPin) {
      latest++;
      clearSecrets();
      signedIn(session, schoolPin);
      if (!dialog.open) dialog.showModal();
    },
  });
  // The spreadsheet listens for keys on the whole document; keep typing in this dialog out of the cells.
  passwordDialog.addEventListener('keydown', (event) => event.stopPropagation());
}
for (const button of setPasswordButtons) button.addEventListener('click', setPassword);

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

for (const input of methodInputs) input.addEventListener('change', showMethod);
showPhone.addEventListener('click', () => setVisible(phone, showPhone, phone.type === 'password'));
showPin.addEventListener('click', () => setVisible(pin, showPin, pin.type === 'password'));
showPassword.addEventListener('click', () => setVisible(password, showPassword, password.type === 'password'));
forgetPinButton.addEventListener('click', () => {
  rememberPin('');
  pin.value = '';
  pin.focus();
});

$('studentLoginClose').addEventListener('click', () => dialog.close());
dialog.addEventListener('close', () => {
  admission.value = '';
  clearSecrets();
  setVisible(pin, showPin, false);
});
// The spreadsheet listens for keys on the whole document; keep typing in this dialog out of the cells.
dialog.addEventListener('keydown', (event) => event.stopPropagation());

setStudent(null);
openButton.hidden = false;
window.addEventListener('focus', restore);
restore();
