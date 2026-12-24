import HexGrid from './hexgrid.js';

/**
 * Packs OSC 1.0 messages (UTF-8 padded strings + big-endian int32/float32 args)
 * into an ArrayBuffer ready for WebSocket transport to bridge.js / midiControl.
 */
export class OSCMessage {
  constructor(address, types = '', args = []) {
    this.address = address;
    this.types = `,${types}`;
    this.args = args;
  }

  encode() {
    const addrBuf = this.stringToBuffer(this.address);
    const typesBuf = this.stringToBuffer(this.types);
    const argsBuf = this.argsToBuffer();

    const totalSize = addrBuf.length + typesBuf.length + argsBuf.length;
    const buffer = new Uint8Array(totalSize);
    buffer.set(addrBuf, 0);
    buffer.set(typesBuf, addrBuf.length);
    buffer.set(argsBuf, addrBuf.length + typesBuf.length);
    return buffer.buffer;
  }

  stringToBuffer(str) {
    const content = new TextEncoder().encode(str);
    const len = content.length + 1; // null terminator
    const paddedLen = Math.ceil(len / 4) * 4;
    const buffer = new Uint8Array(paddedLen);
    buffer.set(content);
    return buffer;
  }

  argsToBuffer() {
    let size = 0;
    const tChars = this.types.substring(1).split('');
    tChars.forEach((t) => {
      if (t === 'i' || t === 'f') size += 4;
    });

    const buffer = new ArrayBuffer(size);
    const view = new DataView(buffer);
    let offset = 0;
    tChars.forEach((t, idx) => {
      if (t === 'i') {
        view.setInt32(offset, this.args[idx], false);
        offset += 4;
      } else if (t === 'f') {
        view.setFloat32(offset, this.args[idx], false);
        offset += 4;
      }
    });
    return new Uint8Array(buffer);
  }
}

export function initOscClient(options = {}) {
  const {
    precision = 1,
    bindOctaveSelect = true,
    onMessage = null,
    reconnectMs = 5000,
    wsPort = 8081,
    doc = document,
    win = window,
    WebSocketImpl = win.WebSocket,
    hexGrid = HexGrid
  } = options;

  const ipInput = doc.getElementById('osc-ip');
  const portInput = doc.getElementById('osc-port');
  const toggleInput = doc.getElementById('osc-toggle');
  const octaveSelect = doc.getElementById('osc-octave');
  const panicNotesBtn = doc.getElementById('btn-panic-notes');
  const panicSoundBtn = doc.getElementById('btn-panic-sound');
  const oscMonitor = doc.getElementById('osc-monitor');

  const oscStatus = {
    enabled: false,
    linked: false,
    ip: (ipInput && ipInput.value) || '127.0.0.1',
    port: parseInt(portInput && portInput.value, 10) || 57120,
    socket: null
  };
  win.oscStatus = oscStatus;

  const oscLog = [];
  let reconnectTimer = null;
  let destroyed = false;

  function updateOscMonitor(msg) {
    oscLog.push(String(msg));
    if (oscLog.length > 3) oscLog.shift();
    if (oscMonitor) {
      oscMonitor.textContent = '';
      oscLog.forEach((entry, i) => {
        if (i > 0) oscMonitor.appendChild(doc.createElement('br'));
        oscMonitor.appendChild(doc.createTextNode(entry));
      });
    }
  }

  function updateStatusVisuals() {
    const ledSend = doc.getElementById('osc-led-send');
    if (ledSend) ledSend.style.background = oscStatus.enabled ? '#2b8a3e' : '#ff9b9b';
    const ledLink = doc.getElementById('osc-led-link');
    if (ledLink) ledLink.style.background = oscStatus.linked ? '#2b8a3e' : '#ff9b9b';
  }

  function detachSocket(socket) {
    if (!socket) return;
    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    socket.onerror = null;
  }

  function connect() {
    if (destroyed) return;
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }

    if (oscStatus.socket) {
      const prev = oscStatus.socket;
      detachSocket(prev);
      try {
        prev.close();
      } catch {}
      oscStatus.socket = null;
    }

    if (!WebSocketImpl) return;

    const host = (win.location && win.location.hostname) || 'localhost';
    const wsUrl = `ws://${host}:${wsPort}`;
    const socket = new WebSocketImpl(wsUrl);
    socket.binaryType = 'arraybuffer';
    oscStatus.socket = socket;

    socket.onopen = () => {
      oscStatus.linked = true;
      updateStatusVisuals();
      updateOscMonitor('Vínculo Bridge Establecido (WS)');
    };

    if (typeof onMessage === 'function') {
      socket.onmessage = (event) => onMessage(event, { updateOscMonitor, oscStatus });
    }

    socket.onerror = () => {
      // Handled by onclose reconnection flow
    };

    socket.onclose = () => {
      oscStatus.linked = false;
      updateStatusVisuals();
      updateOscMonitor('Vínculo Bridge Perdido. Reintentando...');
      if (!destroyed && reconnectTimer === null) {
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          connect();
        }, reconnectMs);
      }
    };
  }

  const dispatchOSC = function(address, types, args = []) {
    const forcedTypes = String(types || '').replace(/i/g, 'f');
    const visualArgs = args.map((a) => (typeof a === 'number' ? a.toFixed(precision) : a)).join(', ');
    updateOscMonitor(`[${address}, ${visualArgs}]`);

    const openState = WebSocketImpl && WebSocketImpl.OPEN !== undefined ? WebSocketImpl.OPEN : 1;
    if (oscStatus.enabled && oscStatus.linked && oscStatus.socket && oscStatus.socket.readyState === openState) {
      const msg = new OSCMessage(address, forcedTypes, args);
      const packet = msg.encode();
      oscStatus.socket.send(JSON.stringify({
        type: 'osc',
        ip: oscStatus.ip,
        port: oscStatus.port,
        message: Array.from(new Uint8Array(packet))
      }));
    }
  };
  win.dispatchOSC = dispatchOSC;

  if (ipInput) {
    ipInput.addEventListener('input', (e) => {
      oscStatus.ip = e.target.value;
    });
  }
  if (portInput) {
    portInput.addEventListener('input', (e) => {
      oscStatus.port = parseInt(e.target.value, 10) || 0;
    });
  }
  if (toggleInput) {
    toggleInput.addEventListener('change', (e) => {
      oscStatus.enabled = e.target.checked;
      updateStatusVisuals();
      updateOscMonitor(oscStatus.enabled ? 'OSC Habilitado' : 'OSC Deshabilitado');
    });
  }
  if (bindOctaveSelect && octaveSelect) {
    octaveSelect.addEventListener('change', (e) => {
      const val = parseFloat(e.target.value);
      if (typeof win.dispatchOSC === 'function') {
        win.dispatchOSC('/param/a/octave', 'f', [val]);
      }
    });
  }
  if (panicNotesBtn) {
    panicNotesBtn.addEventListener('click', () => {
      if (hexGrid && typeof hexGrid.releaseAllNotes === 'function') {
        hexGrid.releaseAllNotes();
      }
    });
  }
  if (panicSoundBtn) {
    panicSoundBtn.addEventListener('click', () => {
      if (hexGrid && typeof hexGrid.releaseAllNotes === 'function') {
        hexGrid.releaseAllNotes();
      }
      if (typeof win.dispatchOSC === 'function') {
        win.dispatchOSC('/allsoundoff', '', []);
      }
    });
  }

  connect();

  function destroy() {
    destroyed = true;
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (oscStatus.socket) {
      const prev = oscStatus.socket;
      detachSocket(prev);
      try {
        prev.close();
      } catch {}
      oscStatus.socket = null;
    }
  }

  return { oscStatus, updateOscMonitor, dispatchOSC, reconnect: connect, destroy };
}
