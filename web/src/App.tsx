import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import type {
  AnalysisResult,
  ConnectivityMode,
  GeoLocation,
  HopEvent,
  MeshNode,
  MeshPacket,
  PacketLogEntry,
  SachetFeedBundle,
  IndiaOverviewBundle
} from './types';
import { getOrCreateAlias, getOrCreateCoordIdentity, signPacket, verifyPacket } from './lib/crypto';
import { loadLogs, loadMeta, loadPackets, saveAnalysis, saveLocation, saveLog, savePacket } from './lib/storage';
import { decodeWire, encodeWire, makeId } from './lib/packet';
import { requestGpsLocation } from './lib/locationService';
import { checkPythonMlHealth, runLivePredictionPipeline, triggerPythonRetrain } from './lib/mlEngine';
import { fetchSachetAlerts, loadCachedSachet } from './lib/sachetService';
import { fetchIndiaOverview, loadCachedIndiaOverview } from './lib/indiaService';
import { computeSafeZoneGuidance } from './lib/safeZone';
import { buildNodesFromSectors, connectBleNode, disconnectBleNode, pickTransport, sendBlePacket, simulateDynamicFlood, syncWifiHub } from './lib/transports';
import { AppShell } from './components/AppShell';
import { UserDashboardPage } from './pages/UserDashboardPage';
import { CoordinatorLogin } from './components/CoordinatorLogin';
import { InstantAlertsStack } from './components/NotificationCenter';

const PublicPortalPage = lazy(() => import('./pages/PublicPortalPage').then((m) => ({ default: m.PublicPortalPage })));
const CoordinatorPortalPage = lazy(() => import('./pages/CoordinatorPortalPage').then((m) => ({ default: m.CoordinatorPortalPage })));
const MeshPage = lazy(() => import('./pages/MeshPage').then((m) => ({ default: m.MeshPage })));
const QrModal = lazy(() => import('./components/QrModal').then((m) => ({ default: m.QrModal })));
const InstallAppModal = lazy(() => import('./components/InstallAppModal').then((m) => ({ default: m.InstallAppModal })));
import { loadStoredSession, logoutCoordinator, type CoordinatorSession } from './lib/auth';
import {
  getBrowserNotificationPermission,
  playAlertChime,
  requestBrowserNotificationPermission,
  sendBrowserNotification,
  type AppNotificationItem,
  type NotifSeverity
} from './lib/notifications';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export default function App() {
  const coord = useMemo(() => getOrCreateCoordIdentity(), []);
  const alias = useMemo(() => getOrCreateAlias(), []);

  const [mode, setMode] = useState<ConnectivityMode>(typeof navigator !== 'undefined' && navigator.onLine ? 'ONLINE' : 'BLACKOUT');
  const [canRetrain, setCanRetrain] = useState(false);
  const [location, setLocation] = useState<GeoLocation | null>(null);
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);
  const [packets, setPackets] = useState<MeshPacket[]>([]);
  const [logs, setLogs] = useState<PacketLogEntry[]>([]);
  const [nodes, setNodes] = useState<MeshNode[]>(() => buildNodesFromSectors([]));
  const [hopEvents, setHopEvents] = useState<HopEvent[]>([]);
  const [qrPacket, setQrPacket] = useState<MeshPacket | null>(null);
  const [bleConnected, setBleConnected] = useState(false);
  const [bleName, setBleName] = useState<string | null>(null);
  const [bleError, setBleError] = useState<string | null>(null);
  const [bleTelemetry, setBleTelemetry] = useState<string | null>(null);
  const [wifiStatus, setWifiStatus] = useState('Not probed (join KavachMesh-Node-01 Wi-Fi first)');
  const [toast, setToast] = useState<string | null>(null);
  const [sachet, setSachet] = useState<SachetFeedBundle | null>(() => loadCachedSachet());
  const [indiaOverview, setIndiaOverview] = useState<IndiaOverviewBundle | null>(() => loadCachedIndiaOverview());
  const [loadingIndia, setLoadingIndia] = useState(false);
  const [coordSession, setCoordSession] = useState<CoordinatorSession | null>(() => loadStoredSession());
  const [autoMeshEnabled, setAutoMeshEnabled] = useState(true);
  const [autoQueue, setAutoQueue] = useState<MeshPacket[]>([]);
  const [lastAutoRelayAt, setLastAutoRelayAt] = useState<number | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [browserNotifPerm, setBrowserNotifPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    getBrowserNotificationPermission()
  );
  const [notifHistory, setNotifHistory] = useState<AppNotificationItem[]>([]);
  const [instantAlerts, setInstantAlerts] = useState<AppNotificationItem[]>([]);

  const emitInstantNotification = (
    id: string,
    title: string,
    body: string,
    severity: NotifSeverity,
    source: string
  ) => {
    const item: AppNotificationItem = { id, title, body, severity, ts: Date.now(), read: false, source };
    setNotifHistory((prev) => (prev.some((x) => x.id === id) ? prev : [item, ...prev].slice(0, 25)));
    setInstantAlerts((prev) => (prev.some((x) => x.id === id) ? prev : [item, ...prev].slice(0, 3)));
    playAlertChime(severity);
    void sendBrowserNotification(id, title, body, severity);
    window.setTimeout(() => {
      setInstantAlerts((prev) => prev.filter((x) => x.id !== id));
    }, 6500);
  };

  useEffect(() => {
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
    setIsStandalone(standalone);
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsStandalone(true);
      setInstallPrompt(null);
      notify('KavachAI installed as a standalone Web App.');
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const handleEnableBrowserNotif = async () => {
    const perm = await requestBrowserNotificationPermission();
    setBrowserNotifPerm(perm);
    if (perm === 'granted') {
      emitInstantNotification(
        `welcome-${Date.now()}`,
        'Browser Alerts Enabled',
        'You will now receive instant in-app and browser alerts for verified warnings and urgent SACHET updates.',
        'verified',
        'KavachAI'
      );
    } else if (perm === 'denied') {
      notify('Browser notifications blocked. In-app instant alerts remain active.');
    }
  };

  const handleTriggerInstall = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const res = await installPrompt.userChoice;
    if (res.outcome === 'accepted') {
      setIsStandalone(true);
    }
    setInstallPrompt(null);
  };

  const notify = (m: string) => {
    setToast(m);
    window.setTimeout(() => setToast((cur) => (cur === m ? null : cur)), 4200);
  };

  const pushLog = (entry: PacketLogEntry) => {
    setLogs((p) => [entry, ...p].slice(0, 60));
    void saveLog(entry);
  };

  const runAnalysisFor = async (loc: GeoLocation) => {
    setAnalyzing(true);
    setLocError(null);
    try {
      let sensorOverride: { tempC?: number; hum?: number } | null = null;
      if (bleTelemetry) {
        try {
          const t = JSON.parse(bleTelemetry) as { tempC?: number; hum?: number };
          sensorOverride = { tempC: t.tempC, hum: t.hum };
        } catch {}
      }
      const res = await runLivePredictionPipeline(loc, [], sensorOverride);
      setAnalysis(res);
      setNodes(buildNodesFromSectors(res.sectors));
      void saveAnalysis(res);
      void fetchSachetAlerts(loc.lat, loc.lon).then((b) => {
        setSachet(b);
        const nearby = b.alerts.filter((a) => a.distanceKm != null && a.distanceKm <= 350);
        const verifiedNow = packets.filter((p) => p.type === 'ALERT' && p.status === 'VERIFIED');
        const guidance = computeSafeZoneGuidance(res, verifiedNow, nearby);
        if (guidance.hasActiveAlert) {
          emitInstantNotification(
            `nearby-${loc.label}-${res.draftAlert.hazard}-${res.draftAlert.riskLevel}`,
            `Nearby Alert: ${res.draftAlert.hazard} (${res.draftAlert.riskLevel})`,
            `${guidance.directionLabel} — ${guidance.recommendedSector.label} (${guidance.recommendedSector.riskLevel}, AQI ${guidance.recommendedSector.usAqi}).`,
            guidance.currentSector.riskLevel === 'CRITICAL' ? 'critical' : 'warn',
            loc.label
          );
        }
      });
      notify(`Updated live climate status & safe-zone guidance for ${loc.label}.`);
    } catch (err) {
      setLocError(err instanceof Error ? err.message : 'Unable to fetch live data.');
    } finally {
      setAnalyzing(false);
    }
  };

  const refreshIndiaData = async () => {
    setLoadingIndia(true);
    try {
      const data = await fetchIndiaOverview();
      if (data) setIndiaOverview(data);
    } finally {
      setLoadingIndia(false);
    }
  };

  useEffect(() => {
    let active = true;
    void checkPythonMlHealth().then((h) => active && setCanRetrain(h.online));
    (async () => {
      const [sp, sl, sLoc, sAna] = await Promise.all([
        loadPackets(),
        loadLogs(),
        loadMeta<GeoLocation>('last_location'),
        loadMeta<AnalysisResult>('latest_analysis')
      ]);
      if (!active) return;
      // Only keep verified packets in state
      setPackets(sp.filter((p) => p.status === 'VERIFIED'));
      if (sl.length) setLogs(sl);
      if (sLoc) {
        setLocation(sLoc);
        void fetchSachetAlerts(sLoc.lat, sLoc.lon).then((b) => active && setSachet(b));
      } else {
        void fetchSachetAlerts().then((b) => active && setSachet(b));
      }
      if (sAna) {
        setAnalysis(sAna);
        setNodes(buildNodesFromSectors(sAna.sectors));
      }
    })();
    return () => { active = false; };
  }, []);

  // Automated internet drop / restore detection -> auto-switch mode & flush queued mesh packets
  useEffect(() => {
    const onOffline = () => {
      if (!autoMeshEnabled) return;
      setMode('BLACKOUT');
      notify('Internet lost — automated offline mesh failover activated.');
    };
    const onOnline = () => {
      if (!autoMeshEnabled) return;
      setMode('ONLINE');
      if (autoQueue.length > 0) {
        autoQueue.forEach((pkt) => {
          if (bleConnected) void sendBlePacket(pkt).catch(() => {});
          const sim = simulateDynamicFlood(nodes, pkt, 'CENTER');
          setNodes(sim.nodes);
          setHopEvents(sim.events);
        });
        setAutoQueue([]);
        setLastAutoRelayAt(Date.now());
        notify(`Connection restored — auto-flushed ${autoQueue.length} buffered packet(s).`);
      }
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoMeshEnabled, autoQueue, bleConnected, nodes]);

  // Automated periodic store-and-forward relay for offline/no-internet areas
  useEffect(() => {
    if (!autoMeshEnabled || packets.length === 0) return;
    const interval = window.setInterval(() => {
      const offlineNodes = nodes.filter((n) => !n.online);
      const latestVerified = packets.find((p) => p.status === 'VERIFIED');
      if (!latestVerified) return;

      if (bleConnected) {
        void sendBlePacket(latestVerified).catch(() => {});
      }
      if (mode === 'BLACKOUT') {
        void syncWifiHub(latestVerified, coord.pubHex).then((res) => {
          if (res.ok) {
            res.packets.forEach((p) => ingestVerifiedPacket(p));
            setWifiStatus(`Auto-synced ${res.packets.length} packet(s)`);
          }
        });
      }
      if (offlineNodes.length > 0 || mode === 'BLACKOUT') {
        setAutoQueue((prev) =>
          prev.some((q) => q.id === latestVerified.id) ? prev : [...prev, latestVerified].slice(-12)
        );
        const sim = simulateDynamicFlood(nodes, latestVerified, 'CENTER');
        setNodes(sim.nodes);
        setHopEvents(sim.events);
        setLastAutoRelayAt(Date.now());
      }
    }, 15000);
    return () => window.clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoMeshEnabled, mode, bleConnected, packets, nodes]);

  const handleUseGps = async () => {
    setAnalyzing(true);
    setLocError(null);
    try {
      const loc = await requestGpsLocation();
      setLocation(loc);
      void saveLocation(loc);
      await runAnalysisFor(loc);
    } catch (err) {
      setLocError(err instanceof Error ? err.message : 'GPS failed.');
      setAnalyzing(false);
    }
  };

  const handleSelectLocation = (loc: GeoLocation) => {
    setLocation(loc);
    void saveLocation(loc);
    void runAnalysisFor(loc);
  };

  const ingestVerifiedPacket = (rawPkt: MeshPacket): string => {
    const status = verifyPacket(rawPkt, coord.pubHex);
    if (status !== 'VERIFIED') {
      pushLog({
        id: makeId('l'),
        packetId: rawPkt.id,
        type: rawPkt.type,
        transport: rawPkt.transport,
        direction: 'BLOCKED',
        bytes: new TextEncoder().encode(encodeWire(rawPkt, true)).length,
        ttl: rawPkt.ttl,
        status: 'SPOOF_BLOCKED',
        route: 'Rejected (unverified signature)',
        ts: Date.now()
      });
      return `Rejected packet ${rawPkt.id}: signature could not be verified.`;
    }
    const verified: MeshPacket = { ...rawPkt, status: 'VERIFIED' };
    setPackets((prev) => (prev.some((p) => p.id === verified.id) ? prev : [verified, ...prev].slice(0, 50)));
    void savePacket(verified);
    pushLog({
      id: makeId('l'),
      packetId: verified.id,
      type: verified.type,
      transport: verified.transport,
      direction: 'RX',
      bytes: new TextEncoder().encode(encodeWire(verified, true)).length,
      ttl: verified.ttl,
      status: 'VERIFIED',
      route: `${verified.transport} → Verified Store`,
      ts: Date.now()
    });
    return `Imported verified alert ${verified.id}.`;
  };

  const handleApproveAlert = async (msg: string, targetSectors: string[]) => {
    if (!analysis) return;
    const transport = pickTransport(mode, bleConnected);
    const ts = Date.now();
    const base = {
      id: makeId('a'),
      type: 'ALERT' as const,
      place: analysis.location.label,
      sectors: targetSectors,
      hazard: analysis.draftAlert.hazard,
      sev: (analysis.draftAlert.riskLevel === 'CRITICAL' ? 3 : analysis.draftAlert.riskLevel === 'ELEVATED' ? 2 : 1) as 1 | 2 | 3,
      ttl: analysis.draftAlert.recommendedTtl,
      ts,
      msg,
      sourceAlias: 'COORD',
      transport,
      status: 'VERIFIED' as const,
      hops: 0
    };
    const signed: MeshPacket = { ...base, sig: signPacket(base, coord.privHex) };
    setPackets((p) => [signed, ...p]);
    void savePacket(signed);
    if (bleConnected) await sendBlePacket(signed).catch(() => {});
    const sim = simulateDynamicFlood(nodes, signed, 'CENTER');
    setNodes(sim.nodes);
    setHopEvents(sim.events);
    if (autoMeshEnabled) {
      setLastAutoRelayAt(Date.now());
      if (mode === 'BLACKOUT' || sim.nodes.some((n) => !n.online)) {
        setAutoQueue((prev) => (prev.some((q) => q.id === signed.id) ? prev : [...prev, signed].slice(-12)));
      }
    }
    pushLog({
      id: makeId('l'),
      packetId: signed.id,
      type: 'ALERT',
      transport,
      direction: 'TX',
      bytes: new TextEncoder().encode(encodeWire(signed, true)).length,
      ttl: signed.ttl,
      status: 'VERIFIED',
      route: `Approved → Ed25519 → ${targetSectors.join(',')}`,
      ts
    });
    notify(`Published verified alert ${signed.id} to ${targetSectors.join(', ')}.`);
    emitInstantNotification(
      `verified-${signed.id}`,
      `Verified ${signed.hazard} Alert`,
      signed.msg,
      'verified',
      `Areas: ${targetSectors.join(', ')}`
    );
  };

  return (
    <AppShell
      mode={mode}
      pendingApproval={Boolean(analysis)}
      isCoordinatorAuthed={Boolean(coordSession)}
      bleConnected={bleConnected}
      autoMeshEnabled={autoMeshEnabled}
      alias={alias}
      toast={toast}
      isStandalone={isStandalone}
      browserNotifPerm={browserNotifPerm}
      notifHistory={notifHistory}
      onDismissToast={() => setToast(null)}
      onCycleMode={() => setMode((m) => (m === 'ONLINE' ? 'LOW_SIGNAL' : m === 'LOW_SIGNAL' ? 'BLACKOUT' : 'ONLINE'))}
      onOpenInstall={() => setInstallModalOpen(true)}
      onEnableBrowserNotif={() => void handleEnableBrowserNotif()}
      onMarkAllNotifRead={() => setNotifHistory((p) => p.map((n) => ({ ...n, read: true })))}
    >
      <Suspense fallback={<div className="card" style={{ padding: 24, textAlign: 'center' }}>Loading…</div>}>
        <Routes>
        <Route
          path="/"
          element={
            <UserDashboardPage
              isCoordinatorAuthed={Boolean(coordSession)}
              analysis={analysis}
              packets={packets}
            />
          }
        />
        <Route
          path="/alerts"
          element={
            <PublicPortalPage
              location={location}
              analysis={analysis}
              sachet={sachet}
              packets={packets}
              analyzing={analyzing}
              locError={locError}
              onUseGps={() => void handleUseGps()}
              onSelectLocation={handleSelectLocation}
              onRefresh={() => location && void runAnalysisFor(location)}
              onShowQr={setQrPacket}
            />
          }
        />
        <Route path="/public" element={<Navigate to="/alerts" replace />} />
        <Route
          path="/coordinator"
          element={
            coordSession ? (
              <CoordinatorPortalPage
                location={location}
                analysis={analysis}
                indiaOverview={indiaOverview}
                loadingIndia={loadingIndia}
                canRetrain={canRetrain}
                packets={packets}
                shortPub={coord.shortPub}
                coordinatorId={coordSession.userId}
                analyzing={analyzing}
                locError={locError}
                onUseGps={() => void handleUseGps()}
                onSelectLocation={handleSelectLocation}
                onRefresh={() => location && void runAnalysisFor(location)}
                onRefreshIndia={() => void refreshIndiaData()}
                onRetrainMl={async () => {
                  const ok = await triggerPythonRetrain(coordSession.token);
                  notify(ok ? 'Model weights refreshed.' : 'Model refresh service unavailable.');
                  if (ok && location) void runAnalysisFor(location);
                }}
                onApproveAlert={(msg, sec) => void handleApproveAlert(msg, sec)}
                onLogout={() => {
                  void logoutCoordinator(coordSession);
                  setCoordSession(null);
                  notify('Signed out of Gov India Portal.');
                }}
              />
            ) : (
              <CoordinatorLogin
                onSuccess={(sess) => {
                  setCoordSession(sess);
                  void refreshIndiaData();
                  notify(`Signed in as ${sess.userId}. All-India Gov Portal unlocked.`);
                }}
              />
            )
          }
        />
        <Route
          path="/mesh"
          element={
            coordSession ? (
              <MeshPage
                nodes={nodes}
                hopEvents={hopEvents}
                packets={packets}
                logs={logs}
                bleConnected={bleConnected}
                bleName={bleName}
                bleError={bleError}
                bleTelemetry={bleTelemetry}
                wifiStatus={wifiStatus}
                autoMeshEnabled={autoMeshEnabled}
                autoQueueCount={autoQueue.length}
                lastAutoRelayAt={lastAutoRelayAt}
                onToggleAutoMesh={() => {
                  setAutoMeshEnabled((v) => !v);
                  notify(!autoMeshEnabled ? 'Automated offline mesh relay enabled.' : 'Automated offline mesh relay paused.');
                }}
                onToggleNode={(id) => {
                  setNodes((prev) => {
                    const next = prev.map((n) => (n.id === id ? { ...n, online: !n.online } : n));
                    const restored = next.find((n) => n.id === id && n.online);
                    // Auto-flush store-and-forward queue when an offline area reconnects
                    if (autoMeshEnabled && restored && autoQueue.length > 0) {
                      const latest = autoQueue[autoQueue.length - 1];
                      const sim = simulateDynamicFlood(next, { ...latest, id: makeId('afl') }, 'CENTER');
                      setHopEvents(sim.events);
                      setLastAutoRelayAt(Date.now());
                      setAutoQueue([]);
                      notify(`${id} reconnected — auto-delivered ${autoQueue.length} buffered alert(s).`);
                      return sim.nodes;
                    }
                    return next;
                  });
                }}
                onSimulateFlood={() => {
                  const target = packets[0];
                  if (!target) {
                    notify('Publish a verified alert in Approval Gate first to simulate relay.');
                    return;
                  }
                  const sim = simulateDynamicFlood(nodes, { ...target, id: makeId('sim') }, 'CENTER');
                  setNodes(sim.nodes);
                  setHopEvents(sim.events);
                  notify(`Simulated relay across ${sim.reached}/${nodes.length} areas.`);
                }}
                onConnectBle={async () => {
                  setBleError(null);
                  try {
                    const name = await connectBleNode(
                      coord.pubHex,
                      (p) => notify(ingestVerifiedPacket(p)),
                      setBleTelemetry,
                      () => { setBleConnected(false); setBleName(null); }
                    );
                    setBleConnected(true);
                    setBleName(name);
                    notify(`Paired ${name} via Web Bluetooth.`);
                  } catch (e) {
                    setBleError(e instanceof Error ? e.message : 'Cancelled');
                  }
                }}
                onDisconnectBle={() => { disconnectBleNode(); setBleConnected(false); setBleName(null); }}
                onSyncWifi={async () => {
                  const res = await syncWifiHub(packets[0] ?? null, coord.pubHex);
                  if (!res.ok) {
                    setWifiStatus('Unreachable (join KavachMesh-Node-01 SSID)');
                    return;
                  }
                  res.packets.forEach((p) => ingestVerifiedPacket(p));
                  setWifiStatus(`Synced ${res.packets.length} packet(s).`);
                }}
                onDecodeRaw={(raw) => {
                  const d = decodeWire(raw, coord.pubHex, 'QR_MULE');
                  return d ? ingestVerifiedPacket(d) : 'Invalid wire packet JSON.';
                }}
                onShowQr={setQrPacket}
              />
            ) : (
              <CoordinatorLogin
                onSuccess={(sess) => {
                  setCoordSession(sess);
                  void refreshIndiaData();
                  notify(`Signed in as ${sess.userId}. Gov Portal & Offline Mesh unlocked.`);
                }}
              />
            )
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        {qrPacket && <QrModal packet={qrPacket} onClose={() => setQrPacket(null)} />}
        {installModalOpen && (
          <InstallAppModal
            canPromptNative={Boolean(installPrompt)}
            isStandalone={isStandalone}
            onTriggerInstall={() => void handleTriggerInstall()}
            onClose={() => setInstallModalOpen(false)}
          />
        )}
      </Suspense>
      <InstantAlertsStack
        items={instantAlerts}
        onDismiss={(id) => setInstantAlerts((prev) => prev.filter((x) => x.id !== id))}
      />
    </AppShell>
  );
}
