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
const admission = $('studentAdmission');
const phone = $('studentPhone');
const showPhone = $('studentPhoneToggle');
const message = $('studentLoginMessage');
const submitButton = $('studentLoginSubmit');
const signOutButton = $('studentSignOut');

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
  for (const control of [admission, phone, showPhone, submitButton, signOutButton]) control.disabled = value;
}

function hidePhone() {
  phone.value = '';
  phone.type = 'password';
  showPhone.textContent = 'Show';
  showPhone.setAttribute('aria-pressed', 'false');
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
  dialog.showModal();
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (busy) return;
  const request = ++latest;
  const details = [admission.value, phone.value];
  setBusy(true);
  showMessage('Checking your details. This can take a minute the first time…');
  try {
    const session = await sso.login(...details);
    if (request !== latest) return;
    setStudent(session);
    admission.value = '';
    showMessage('You are also signed in to Slide Studio and HTML Studio.');
  } catch (error) {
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
  const visible = phone.type === 'password';
  phone.type = visible ? 'text' : 'password';
  showPhone.textContent = visible ? 'Hide' : 'Show';
  showPhone.setAttribute('aria-pressed', String(visible));
});

$('studentLoginClose').addEventListener('click', () => dialog.close());
dialog.addEventListener('close', () => {
  admission.value = '';
  hidePhone();
});
// The spreadsheet listens for keys on the whole document; keep typing in this dialog out of the cells.
dialog.addEventListener('keydown', (event) => event.stopPropagation());

setStudent(null);
openButton.hidden = false;
window.addEventListener('focus', restore);
restore();
