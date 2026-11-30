/*
 * Madden League Trade Calculator - Feedback (Web v5.0)
 *
 * A Feedback button on the calculator: type (Bug / Idea / Other), a message
 * (up to 1,000 characters), an optional name, and the current trade if
 * "Include this trade" is ticked. The league and page version are added.
 * Only the site owner sees it (Owner mode inbox).
 *
 * Built but switched off: until the owner turns it on, the button reads
 * "Feedback · Coming soon" and can't be selected. The database checks the
 * switch again and limits each browser to 5 a day.
 *
 * Loaded last. Uses $ (calculator-ui.js) and buildTradeSnapshot.
 */
(function () {
  'use strict';

  const STORE_CLIENT = 'madden-feedback-client';
  const PAGE_VERSION = 'v5.0';
  const MAX = 1000;
  const fb = { enabled: false, sending: false };

  function storageGet(key) {
    try { return window.localStorage.getItem(key); } catch { return null; }
  }

  function storageSet(key, value) {
    try { window.localStorage.setItem(key, value); } catch { /* not remembered */ }
  }

  // A random ID for this browser (stored only as a hash), for the daily limit.
  function clientId() {
    let id = storageGet(STORE_CLIENT);
    if (id && /^[0-9a-f]{32}$/.test(id)) return id;
    let bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    id = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    storageSet(STORE_CLIENT, id);
    return id;
  }

  function paintButton() {
    let button = $('#feedbackButton');
    if (!button) return;
    button.disabled = !fb.enabled;
    button.textContent = fb.enabled ? 'Feedback' : 'Feedback · Coming soon';
    button.title = fb.enabled ? 'Send feedback to the site owner' : 'Feedback is coming soon';
  }

  function close() {
    $('#feedbackForm').hidden = true;
    $('#feedbackError').textContent = '';
  }

  function open() {
    if (!fb.enabled) return;
    $('#feedbackForm').hidden = false;
    $('#feedbackError').textContent = '';
    count();
    $('#feedbackMessage').focus();
  }

  function count() {
    let n = ($('#feedbackMessage').value || '').length;
    $('#feedbackCount').textContent = `${n.toLocaleString()} / 1,000`;
  }

  async function send(event) {
    if (event) event.preventDefault();
    if (fb.sending || !fb.enabled) return null;
    let message = ($('#feedbackMessage').value || '').trim();
    if (!message || message.length > MAX) {
      $('#feedbackError').textContent = 'Write a message of up to 1,000 characters.';
      return null;
    }
    let trade = null;
    if ($('#feedbackTrade').checked && typeof buildTradeSnapshot === 'function') {
      try { trade = buildTradeSnapshot(); } catch { trade = null; }
    }
    let league = window.LeagueMode?.isLeague() ? window.LeagueMode.state.entered : null;
    fb.sending = true;
    $('#feedbackSend').disabled = true;
    try {
      let result = await window.MaddenStorage.submitFeedback({
        kind: $('#feedbackKind').value,
        message,
        name: ($('#feedbackName').value || '').trim() || null,
        leagueName: league ? league.name : null,
        pageVersion: PAGE_VERSION,
        trade,
        client: clientId()
      });
      if (result.ok) {
        $('#feedbackMessage').value = '';
        $('#feedbackTrade').checked = false;
        close();
        let status = $('#status');
        if (status) status.textContent = 'Thanks: your feedback was sent to the site owner.';
      } else if (result.status === 'LIMIT') {
        $('#feedbackError').textContent = "You've sent the most feedback for today. Try again tomorrow.";
      } else if (result.status === 'OFF') {
        fb.enabled = false;
        paintButton();
        $('#feedbackError').textContent = 'Feedback is switched off right now.';
      } else {
        $('#feedbackError').textContent = result.error;
      }
      return result;
    } finally {
      fb.sending = false;
      $('#feedbackSend').disabled = false;
    }
  }

  async function refresh() {
    if (!window.MaddenStorage?.isConfigured || !window.MaddenStorage.siteFlags) {
      fb.enabled = false;
    } else {
      let flags = await window.MaddenStorage.siteFlags();
      fb.enabled = !!(flags.ok && flags.feedbackEnabled);
    }
    paintButton();
    if (!fb.enabled) close();
  }

  $('#feedbackButton').onclick = open;
  $('#feedbackCancel').onclick = close;
  $('#feedbackForm').onsubmit = send;
  $('#feedbackMessage').oninput = count;
  paintButton();
  let ready = refresh();

  window.FeedbackForm = Object.freeze({ ready, refresh, open, send, _fb: fb });
})();
