/* A small client for Supabase Realtime: one channel, with broadcast messages and "who is here" (presence).
   No library needed. It reconnects by itself after a lost signal, a locked screen or a change of network.

   const connect = CRRealtime.createConnector({url, key});
   const channel = connect(topic, {presenceKey, onMessage(event, payload), onPresence(Set of keys), onStatus('online'|'offline')});
   channel.send(event, payload);   channel.close();                                                                     */
(function (root) {
'use strict';
function createConnector({url, key}, Socket) {
  return function connect(topic, {presenceKey, onMessage, onPresence, onStatus}) {
    const WS = Socket || root.WebSocket, full = 'realtime:' + topic;
    const address = url.replace(/^http/, 'ws') + '/realtime/v1/websocket?apikey=' + encodeURIComponent(key) + '&vsn=1.0.0';
    let ws = null, ref = 0, joinRef = null, joined = false, closed = false, beat = null, waitingBeat = false, tries = 0, timer = null;
    const outbox = [], here = new Map();   // presence key -> set of connection references

    const raw = (t, event, payload) => { const r = String(++ref); if (ws && ws.readyState === 1) ws.send(JSON.stringify({topic: t, event, payload, ref: r, join_ref: joinRef})); return r; };
    const broadcast = ([event, payload]) => raw(full, 'broadcast', {type: 'broadcast', event, payload});
    const tellPresence = () => onPresence && onPresence(new Set([...here].filter(([, refs]) => refs.size).map(([k]) => k)));
    function presence(joins, leaves) {
      for (const [k, v] of Object.entries(joins || {})) { const set = here.get(k) || new Set(); v.metas.forEach(m => set.add(m.phx_ref)); here.set(k, set); }
      for (const [k, v] of Object.entries(leaves || {})) { const set = here.get(k); if (set) v.metas.forEach(m => set.delete(m.phx_ref)); }
      tellPresence();
    }
    function lost() {
      clearInterval(beat); const was = joined; joined = false; here.clear();
      if (ws) { ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null; try { ws.close(); } catch {} ws = null; }
      if (closed) return;
      if (was && onStatus) onStatus('offline');
      clearTimeout(timer); timer = setTimeout(open, Math.min(8000, 500 * 2 ** tries++));
    }
    function open() {
      if (closed) return;
      try { ws = new WS(address); } catch { return lost(); }
      timer = setTimeout(() => { if (!joined) lost(); }, 10000);
      ws.onopen = () => {
        joinRef = String(ref + 1);
        raw(full, 'phx_join', {config: {broadcast: {self: false, ack: false}, presence: {key: presenceKey, enabled: true}, private: false}});
        waitingBeat = false;
        beat = setInterval(() => { if (waitingBeat) return lost(); waitingBeat = true; raw('phoenix', 'heartbeat', {}); }, 20000);
      };
      ws.onmessage = e => {
        let m; try { m = JSON.parse(e.data); } catch { return; }
        if (m.topic === 'phoenix') { waitingBeat = false; return; }
        if (m.topic !== full) return;
        if (m.event === 'phx_reply' && m.ref === joinRef) {
          if (m.payload.status !== 'ok') return lost();
          joined = true; tries = 0; clearTimeout(timer);
          raw(full, 'presence', {type: 'presence', event: 'track', payload: {at: Date.now()}});
          if (onStatus) onStatus('online');
          outbox.splice(0).forEach(broadcast);
        } else if (m.event === 'broadcast') onMessage(m.payload.event, m.payload.payload);
        else if (m.event === 'presence_state') { here.clear(); presence(m.payload, null); }
        else if (m.event === 'presence_diff') presence(m.payload.joins, m.payload.leaves);
        else if (m.event === 'phx_error' || m.event === 'phx_close') lost();
      };
      ws.onclose = ws.onerror = () => lost();
    }
    open();
    return {
      send(event, payload) { if (joined) broadcast([event, payload]); else { outbox.push([event, payload]); if (outbox.length > 300) outbox.shift(); } },
      close() { closed = true; clearTimeout(timer); clearInterval(beat); if (ws) { raw(full, 'phx_leave', {}); ws.onclose = ws.onerror = ws.onmessage = null; try { ws.close(1000); } catch {} ws = null; } }
    };
  };
}
const api = {createConnector};
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CRRealtime = api;
})(typeof window !== 'undefined' ? window : globalThis);
