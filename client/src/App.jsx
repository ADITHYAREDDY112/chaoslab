import { useCallback, useEffect, useMemo, useState } from 'react';
import ReactFlow, { Background, Controls, MarkerType } from 'reactflow';
import { api } from './api.js';

const COLORS = { healthy: '#1b998b', degraded: '#e9a23b', down: '#d1344a' };
// Layout is a presentation concern, so it lives in the client, not the topology.
const POSITIONS = {
  checkout: { x: 300, y: 0 },
  auth: { x: 0, y: 150 }, inventory: { x: 200, y: 150 }, payment: { x: 400, y: 150 }, notification: { x: 600, y: 150 },
  db: { x: 300, y: 310 },
};

const fmtMs = (ms) => (ms == null ? 'active' : ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`);

export default function App() {
  const [topology, setTopology] = useState(null);
  const [data, setData] = useState(null);       // { states, summary, faults }
  const [selected, setSelected] = useState('db');
  const [preview, setPreview] = useState(null); // blast radius preview
  const [order, setOrder] = useState(null);
  const [incidents, setIncidents] = useState({ incidents: [], mttrMs: null });
  const [latency, setLatency] = useState(1500);
  const [errRate, setErrRate] = useState(0.4);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    try {
      const [s, i] = await Promise.all([api.state(), api.incidents()]);
      setData(s); setIncidents(i); setError('');
    } catch (e) { setError(e.message); }
  }, []);

  useEffect(() => { api.topology().then(setTopology).catch((e) => setError(e.message)); }, []);
  useEffect(() => { refresh(); const t = setInterval(refresh, 2000); return () => clearInterval(t); }, [refresh]);
  useEffect(() => { if (selected) api.impact(selected).then(setPreview).catch(() => setPreview(null)); }, [selected, data]);

  const act = async (fn) => { try { await fn(); await refresh(); } catch (e) { setError(e.message); } };

  const nodes = useMemo(() => (topology && data ? topology.services.map((s) => {
    const st = data.states[s.id];
    return {
      id: s.id, position: POSITIONS[s.id], data: { label: `${s.label}\n${st.state} · ${st.latencyMs}ms` },
      style: {
        background: COLORS[st.state], color: '#fff', border: s.id === selected ? '3px solid #14213d' : '3px solid transparent',
        borderRadius: 6, width: 150, whiteSpace: 'pre-line', fontWeight: 600, fontSize: 13, textAlign: 'center',
        transition: 'background 400ms',
      },
    };
  }) : []), [topology, data, selected]);

  const edges = useMemo(() => (topology && data ? topology.edges.map((e) => {
    const bad = data.states[e.to].state !== 'healthy';
    const color = data.states[e.to].state === 'down' ? COLORS.down : bad ? COLORS.degraded : '#8b97a8';
    return {
      id: `${e.from}-${e.to}`, source: e.from, target: e.to, animated: bad,
      style: { stroke: color, strokeWidth: bad ? 3 : 1.5, strokeDasharray: e.type === 'soft' ? '6 4' : undefined },
      markerEnd: { type: MarkerType.ArrowClosed, color },
    };
  }) : []), [topology, data]);

  if (!topology || !data) return <main className="boot">{error || 'Connecting to ChaosLab API…'}</main>;

  const sel = data.states[selected];
  const selLabel = topology.services.find((s) => s.id === selected).label;
  const activeFault = data.faults.find((f) => f.service === selected);

  return (
    <main>
      <header>
        <h1>ChaosLab</h1>
        <p>Break a service and watch what else fails.</p>
        <div className="score" title="Healthy = 1, degraded = 0.5, down = 0">
          <strong>{data.summary.score}%</strong> system health
          <span>{data.summary.healthy} healthy · {data.summary.degraded} degraded · {data.summary.down} down</span>
        </div>
        <button onClick={() => act(async () => { await api.reset(); setOrder(null); })}>Recover everything</button>
      </header>
      {error && <div className="error" role="alert">{error}</div>}

      <section className="map">
        <ReactFlow nodes={nodes} edges={edges} fitView nodesDraggable={false} onNodeClick={(_, n) => setSelected(n.id)} proOptions={{ hideAttribution: true }}>
          <Background /><Controls showInteractive={false} />
        </ReactFlow>
        <p className="legend">Solid arrow: required dependency. Dashed arrow: optional dependency. Arrows point at what a service relies on.</p>
      </section>

      <aside>
        <h2>{selLabel}</h2>
        <p className={`pill ${sel.state}`}>{sel.state}</p>
        <ul className="reasons">{sel.reasons.length ? sel.reasons.map((r) => <li key={r}>{r}</li>) : <li>Operating normally</li>}</ul>

        {activeFault ? (
          <button onClick={() => act(() => api.recover(activeFault._id))}>Recover {selLabel}</button>
        ) : (
          <div className="inject">
            <button className="danger" onClick={() => act(() => api.inject(selected, 'down'))}>Simulate failure</button>
            <div><label>Latency {latency}ms<input type="range" min="100" max="5000" step="100" value={latency} onChange={(e) => setLatency(+e.target.value)} /></label>
              <button onClick={() => act(() => api.inject(selected, 'latency', latency))}>Add latency</button></div>
            <div><label>Error rate {Math.round(errRate * 100)}%<input type="range" min="0.1" max="1" step="0.1" value={errRate} onChange={(e) => setErrRate(+e.target.value)} /></label>
              <button onClick={() => act(() => api.inject(selected, 'error_rate', errRate))}>Add errors</button></div>
          </div>
        )}

        {preview && !activeFault && (
          <div className="preview">
            <h3>If {selLabel} went down</h3>
            {preview.affected.length ? <ul>{preview.affected.map((a) => <li key={a.id}>{a.id}: {a.from} → <b>{a.to}</b></li>)}</ul> : <p>Nothing new would break.</p>}
          </div>
        )}
      </aside>

      <section className="orders">
        <h2>Place an order</h2>
        <button onClick={() => act(async () => setOrder(await api.order()))}>Run checkout</button>
        {order && (
          <div className={`result ${order.success ? (order.degraded ? 'degraded' : 'healthy') : 'down'}`}>
            <b>{order.success ? (order.degraded ? 'Order placed with degraded service' : 'Order placed') : `Order failed at ${order.failedAt}`}</b>
            <span> · {order.totalMs}ms simulated</span>
            <ol>{order.trace.map((t, i) => (
              <li key={i}>{t.action}: <b>{t.status}</b>{t.attempts > 1 ? ` (${t.attempts} attempts)` : ''}{t.fastFail ? ' (circuit open, failed fast)' : ''}{t.error ? ` — ${t.error}` : ''}</li>
            ))}</ol>
          </div>
        )}
      </section>

      <section className="incidents">
        <h2>Incidents {incidents.mttrMs != null && <small>mean time to recover {fmtMs(incidents.mttrMs)}</small>}</h2>
        {incidents.incidents.length === 0 ? <p>No incidents yet. Select a service and choose Simulate failure.</p> : (
          <table><thead><tr><th>Service</th><th>Fault</th><th>Impact</th><th>Duration</th></tr></thead><tbody>
            {incidents.incidents.slice(0, 8).map((i) => (
              <tr key={i._id}><td>{i.service}</td><td>{i.type}{i.type === 'latency' ? ` +${i.value}ms` : i.type === 'error_rate' ? ` ${Math.round(i.value * 100)}%` : ''}</td>
                <td>{i.affected.length} affected</td><td>{fmtMs(i.durationMs)}</td></tr>
            ))}</tbody></table>
        )}
      </section>
    </main>
  );
}
