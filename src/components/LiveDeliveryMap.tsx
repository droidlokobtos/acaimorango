import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  APILoadingStatus,
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Bike,
  Clock,
  ExternalLink,
  MapPin,
  Navigation,
  RefreshCw,
  Route as RouteIcon,
  Store,
} from 'lucide-react';
import type { OrderRecord, StoreSettings } from '../types/index.ts';
import {
  buildFormattedOrderAddress,
  buildGoogleMapsDirectionsUrl,
  calculateDistanceMeters,
} from '../utils/format.ts';

const GOOGLE_MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
const DEFAULT_RS_CENTER: google.maps.LatLngLiteral = { lat: -30.0346, lng: -51.2177 };

export interface LiveDeliveryMapProps {
  mode: 'courier' | 'customer';
  order: OrderRecord;
  settings: StoreSettings;
  deviceCoords?: { lat: number; lng: number } | null;
}

interface RouteSummary {
  distanceMeters: number;
  durationMillis: number;
  startCoords: google.maps.LatLngLiteral | null;
  endCoords: google.maps.LatLngLiteral | null;
}

type ComputeRoutesPromise = ReturnType<typeof google.maps.routes.Route.computeRoutes>;

function formatDistanceLabel(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return '';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1).replace('.', ',')} km`;
}

function formatDurationLabel(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const mins = Math.max(1, Math.round(ms / 60000));
  if (mins < 60) return `~${mins} min`;
  const h = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `~${h}h ${rem}min` : `~${h}h`;
}

function formatGpsTime(isoString?: string): string {
  if (!isoString) return '';
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function toLatLngLiteral(
  pt: google.maps.LatLng | google.maps.LatLngLiteral | null | undefined,
): google.maps.LatLngLiteral | null {
  if (!pt) return null;
  const rawLat = typeof pt.lat === 'function' ? pt.lat() : pt.lat;
  const rawLng = typeof pt.lng === 'function' ? pt.lng() : pt.lng;
  if (typeof rawLat === 'number' && typeof rawLng === 'number') {
    return { lat: rawLat, lng: rawLng };
  }
  return null;
}

interface RouteLayerProps {
  origin: string | google.maps.LatLngLiteral;
  originKey: string;
  destinationAddress: string;
  courierLiveCoords: google.maps.LatLngLiteral | null;
  courierLabel: string;
  storeLabel: string;
  destinationLabel: string;
  mode: 'courier' | 'customer';
  recalculateNonce: number;
  onSummaryChange: (summary: RouteSummary | null) => void;
  onStatusChange: (status: { loading: boolean; error: string | null }) => void;
}

const RouteAndMarkersLayer: React.FC<RouteLayerProps> = ({
  origin,
  originKey,
  destinationAddress,
  courierLiveCoords,
  courierLabel,
  storeLabel,
  destinationLabel,
  mode,
  recalculateNonce,
  onSummaryChange,
  onStatusChange,
}) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');

  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ key: string; promise: ComputeRoutesPromise } | null>(null);
  const hasFittedInitialRef = useRef(false);

  const originRef = useRef(origin);
  const destinationRef = useRef(destinationAddress);
  const onSummaryRef = useRef(onSummaryChange);
  const onStatusRef = useRef(onStatusChange);

  const [routeSummary, setRouteSummary] = useState<RouteSummary | null>(null);

  useEffect(() => {
    originRef.current = origin;
    destinationRef.current = destinationAddress;
    onSummaryRef.current = onSummaryChange;
    onStatusRef.current = onStatusChange;
  });

  useEffect(() => {
    if (!originKey || !destinationAddress) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;
      inFlightRef.current = null;
      setRouteSummary(null);
      onSummaryRef.current(null);
      onStatusRef.current({ loading: false, error: null });
      return;
    }

    if (!routesLib || !map) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      return;
    }

    const requestKey = `${originKey}=>${destinationAddress}#${recalculateNonce}`;
    if (lastFetchedKeyRef.current === requestKey) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      return;
    }

    let cancelled = false;
    const reusesInFlight = inFlightRef.current?.key === requestKey;
    let activePromise: ComputeRoutesPromise;

    if (reusesInFlight && inFlightRef.current) {
      activePromise = inFlightRef.current.promise;
    } else {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;

      const request: google.maps.routes.ComputeRoutesRequest = {
        origin: originRef.current,
        destination: destinationRef.current,
        travelMode: 'DRIVING',
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport', 'legs'],
      };

      activePromise = routesLib.Route.computeRoutes(request);
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    onStatusRef.current({ loading: true, error: null });

    activePromise
      .then(({ routes }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;

        if (!routes || routes.length === 0) {
          setRouteSummary(null);
          onSummaryRef.current(null);
          onStatusRef.current({
            loading: false,
            error: 'Não foi possível traçar a rota automática para este endereço.',
          });
          return;
        }

        const primaryRoute = routes[0];
        const newPolylines = primaryRoute.createPolylines();
        newPolylines.forEach((polyline: google.maps.Polyline) => {
          polyline.setOptions({
            strokeColor: '#4A0E78',
            strokeOpacity: 0.9,
            strokeWeight: 5,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = newPolylines;

        if (primaryRoute.viewport && (!hasFittedInitialRef.current || recalculateNonce > 0)) {
          map.fitBounds(primaryRoute.viewport, 42);
          hasFittedInitialRef.current = true;
        }

        const pathPoints = primaryRoute.path || [];
        const firstLeg = primaryRoute.legs?.[0];
        const startCoords =
          toLatLngLiteral(pathPoints[0]) || toLatLngLiteral(firstLeg?.startLocation);
        const endCoords =
          toLatLngLiteral(pathPoints[pathPoints.length - 1]) ||
          toLatLngLiteral(firstLeg?.endLocation);

        const summary: RouteSummary = {
          distanceMeters: primaryRoute.distanceMeters ?? 0,
          durationMillis: primaryRoute.durationMillis ?? 0,
          startCoords,
          endCoords,
        };
        setRouteSummary(summary);
        onSummaryRef.current(summary);
        onStatusRef.current({ loading: false, error: null });
      })
      .catch(() => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        onStatusRef.current({
          loading: false,
          error: 'Mapa da rota indisponível no momento. Use o botão "Abrir no Google Maps".',
        });
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, originKey, destinationAddress, recalculateNonce]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  // Pan smoothly to follow live courier when coordinates stream in customer mode
  useEffect(() => {
    if (!map || mode !== 'customer' || !courierLiveCoords) return;
    if (!hasFittedInitialRef.current) {
      map.panTo(courierLiveCoords);
      map.setZoom(15);
    }
  }, [map, mode, courierLiveCoords?.lat, courierLiveCoords?.lng]);

  const showStorePin =
    Boolean(routeSummary?.startCoords) &&
    (!courierLiveCoords ||
      (routeSummary?.startCoords &&
        calculateDistanceMeters(routeSummary.startCoords, courierLiveCoords) > 120));

  return (
    <>
      {showStorePin && routeSummary?.startCoords && (
        <AdvancedMarker position={routeSummary.startCoords} title={storeLabel}>
          <div className="flex flex-col items-center">
            <span className="px-2 py-0.5 rounded-md bg-[#4A0E78] text-white text-[10px] font-bold shadow-md mb-1 whitespace-nowrap">
              {storeLabel}
            </span>
            <Pin
              background="#4A0E78"
              borderColor="#2E0B46"
              glyphColor="#FFFFFF"
              scale={0.9}
            >
              <Store className="w-3.5 h-3.5 text-white" />
            </Pin>
          </div>
        </AdvancedMarker>
      )}

      {courierLiveCoords && (
        <AdvancedMarker position={courierLiveCoords} title={courierLabel} zIndex={50}>
          <div className="flex flex-col items-center">
            <span className="px-2 py-0.5 rounded-md bg-[#E11D48] text-white text-[10px] font-bold shadow-md mb-1 whitespace-nowrap">
              {courierLabel}
            </span>
            <div className="relative flex items-center justify-center">
              <span className="absolute w-10 h-10 rounded-full bg-[#E11D48]/30 animate-ping" />
              <div className="relative w-9 h-9 rounded-full bg-[#E11D48] border-2 border-white shadow-lg flex items-center justify-center text-white">
                <Bike className="w-4 h-4" />
              </div>
            </div>
          </div>
        </AdvancedMarker>
      )}

      {routeSummary?.endCoords && (
        <AdvancedMarker position={routeSummary.endCoords} title={destinationLabel} zIndex={30}>
          <div className="flex flex-col items-center">
            <span className="px-2 py-0.5 rounded-md bg-[#059669] text-white text-[10px] font-bold shadow-md mb-1 whitespace-nowrap">
              {destinationLabel}
            </span>
            <Pin background="#059669" borderColor="#065F46" glyphColor="#FFFFFF">
              <MapPin className="w-3.5 h-3.5 text-white" />
            </Pin>
          </div>
        </AdvancedMarker>
      )}
    </>
  );
};

interface InteractiveMapShellProps extends RouteLayerProps {
  directionsHref: string;
  courierHasLiveGps: boolean;
  gpsUpdatedAtLabel: string;
  orderStatus: OrderRecord['status'];
}

const InteractiveMapShell: React.FC<InteractiveMapShellProps> = ({
  origin,
  originKey,
  destinationAddress,
  courierLiveCoords,
  courierLabel,
  storeLabel,
  destinationLabel,
  mode,
  recalculateNonce,
  onSummaryChange,
  onStatusChange,
  directionsHref,
  courierHasLiveGps,
  gpsUpdatedAtLabel,
  orderStatus,
}) => {
  const apiStatus = useApiLoadingStatus();

  if (apiStatus === APILoadingStatus.FAILED || apiStatus === APILoadingStatus.AUTH_FAILURE) {
    return (
      <MapFallbackCard
        mode={mode}
        destinationAddress={destinationAddress}
        directionsHref={directionsHref}
        courierLiveCoords={courierLiveCoords}
        courierHasLiveGps={courierHasLiveGps}
        gpsUpdatedAtLabel={gpsUpdatedAtLabel}
        orderStatus={orderStatus}
        reason="Chave do Google Maps inválida ou sem permissão para este domínio."
      />
    );
  }

  return (
    <div className="relative w-full h-64 sm:h-72 rounded-2xl overflow-hidden border border-[#E4D5EC] bg-[#FAF6FC]">
      <GoogleMap
        mapId="DEMO_MAP_ID"
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        defaultCenter={courierLiveCoords || DEFAULT_RS_CENTER}
        defaultZoom={13}
        gestureHandling="greedy"
        mapTypeControl={false}
        streetViewControl={false}
        fullscreenControl={true}
        className="w-full h-full"
      >
        <RouteAndMarkersLayer
          origin={origin}
          originKey={originKey}
          destinationAddress={destinationAddress}
          courierLiveCoords={courierLiveCoords}
          courierLabel={courierLabel}
          storeLabel={storeLabel}
          destinationLabel={destinationLabel}
          mode={mode}
          recalculateNonce={recalculateNonce}
          onSummaryChange={onSummaryChange}
          onStatusChange={onStatusChange}
        />
      </GoogleMap>
    </div>
  );
};

interface MapFallbackCardProps {
  mode: 'courier' | 'customer';
  destinationAddress: string;
  directionsHref: string;
  courierLiveCoords: google.maps.LatLngLiteral | null;
  courierHasLiveGps: boolean;
  gpsUpdatedAtLabel: string;
  orderStatus: OrderRecord['status'];
  reason: string;
}

const MapFallbackCard: React.FC<MapFallbackCardProps> = ({
  mode,
  destinationAddress,
  directionsHref,
  courierLiveCoords,
  courierHasLiveGps,
  gpsUpdatedAtLabel,
  orderStatus,
  reason,
}) => (
  <div className="rounded-2xl border border-[#E4D5EC] bg-[#FAF6FC] p-4 space-y-3">
    <div className="flex items-start justify-between gap-3">
      <div className="flex items-start gap-2.5">
        <div className="w-9 h-9 rounded-xl bg-white border border-[#E4D5EC] text-[#4A0E78] flex items-center justify-center shrink-0">
          <RouteIcon className="w-4 h-4 text-[#E11D48]" />
        </div>
        <div className="space-y-0.5">
          <p className="text-xs font-bold text-[#2E0B46]">
            {mode === 'courier'
              ? 'Trajeto automático até o cliente'
              : 'Acompanhamento de entrega em tempo real'}
          </p>
          <p className="text-[11px] text-[#5C4B68]">{destinationAddress}</p>
        </div>
      </div>

      {orderStatus === 'delivering' && (
        <span
          className={`shrink-0 px-2 py-0.5 rounded-md text-[10px] font-bold ${
            courierHasLiveGps
              ? 'bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0]'
              : 'bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]'
          }`}
        >
          {courierHasLiveGps ? 'GPS ao vivo ativo' : 'Aguardando GPS'}
        </span>
      )}
    </div>

    {courierLiveCoords && courierHasLiveGps && (
      <div className="p-2.5 rounded-xl bg-white border border-[#EFE6F2] flex items-center justify-between text-[11px] text-[#4A3856]">
        <span className="font-semibold text-[#065F46]">
          Posição do entregador: {courierLiveCoords.lat.toFixed(5)},{' '}
          {courierLiveCoords.lng.toFixed(5)}
        </span>
        {gpsUpdatedAtLabel && (
          <span className="text-[#6E5B7B]">Atualizado {gpsUpdatedAtLabel}</span>
        )}
      </div>
    )}

    <p className="text-[11px] text-[#6E5B7B]">{reason}</p>

    <a
      href={directionsHref}
      target="_blank"
      rel="noopener noreferrer"
      className="w-full h-10 rounded-xl bg-[#4A0E78] hover:bg-[#5B1491] text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors"
    >
      <Navigation className="w-3.5 h-3.5" />
      <span>Abrir Trajeto no Google Maps</span>
      <ExternalLink className="w-3 h-3" />
    </a>
  </div>
);

export const LiveDeliveryMap: React.FC<LiveDeliveryMapProps> = ({
  mode,
  order,
  settings,
  deviceCoords = null,
}) => {
  const [summary, setSummary] = useState<RouteSummary | null>(null);
  const [routeStatus, setRouteStatus] = useState<{ loading: boolean; error: string | null }>({
    loading: false,
    error: null,
  });
  const [recalculateNonce, setRecalculateNonce] = useState(0);

  // Throttled origin anchor for Route.computeRoutes so 5s GPS updates move the marker smoothly
  // without burning Routes API quota on tiny movements (< 250m)
  const [routedCoords, setRoutedCoords] = useState<google.maps.LatLngLiteral | null>(null);

  const courierLiveCoords: google.maps.LatLngLiteral | null = useMemo(() => {
    if (
      typeof order.courierLat === 'number' &&
      typeof order.courierLng === 'number' &&
      Number.isFinite(order.courierLat) &&
      Number.isFinite(order.courierLng)
    ) {
      return { lat: order.courierLat, lng: order.courierLng };
    }
    if (mode === 'courier' && deviceCoords) {
      return deviceCoords;
    }
    return null;
  }, [order.courierLat, order.courierLng, mode, deviceCoords?.lat, deviceCoords?.lng]);

  useEffect(() => {
    if (!courierLiveCoords) {
      setRoutedCoords(null);
      return;
    }
    setRoutedCoords((prev) => {
      if (!prev) return courierLiveCoords;
      const movedMeters = calculateDistanceMeters(prev, courierLiveCoords);
      return movedMeters >= 250 ? courierLiveCoords : prev;
    });
  }, [courierLiveCoords?.lat, courierLiveCoords?.lng]);

  const destinationAddress = useMemo(() => buildFormattedOrderAddress(order), [order]);

  const storeOriginAddress = useMemo(() => {
    const parts = [
      settings.address.trim(),
      settings.city.trim() ? `${settings.city.trim()} - RS` : '',
    ].filter(Boolean);
    if (parts.length > 0) return `${parts.join(', ')}, Brasil`;
    if (order.city.trim()) return `${order.city.trim()} - RS, Brasil`;
    return 'Porto Alegre - RS, Brasil';
  }, [settings.address, settings.city, order.city]);

  const activeOrigin: string | google.maps.LatLngLiteral = routedCoords || storeOriginAddress;
  const activeOriginKey = routedCoords
    ? `${routedCoords.lat.toFixed(4)},${routedCoords.lng.toFixed(4)}`
    : storeOriginAddress;

  const directionsHref = useMemo(
    () => buildGoogleMapsDirectionsUrl(order, courierLiveCoords || storeOriginAddress),
    [order, courierLiveCoords, storeOriginAddress],
  );

  const courierHasLiveGps =
    typeof order.courierLat === 'number' && typeof order.courierLng === 'number';
  const gpsUpdatedAtLabel = formatGpsTime(order.courierLocationUpdatedAt);
  const distanceLabel = summary ? formatDistanceLabel(summary.distanceMeters) : '';
  const durationLabel = summary ? formatDurationLabel(summary.durationMillis) : '';

  const courierLabel = order.courierName ? order.courierName.split(' ')[0] : 'Entregador';
  const storeLabel = settings.storeName || 'Loja';
  const destinationLabel =
    mode === 'courier' ? `Entrega (${order.customerName.split(' ')[0]})` : 'Seu endereço';

  if (!GOOGLE_MAPS_API_KEY) {
    return (
      <MapFallbackCard
        mode={mode}
        destinationAddress={destinationAddress}
        directionsHref={directionsHref}
        courierLiveCoords={courierLiveCoords}
        courierHasLiveGps={courierHasLiveGps}
        gpsUpdatedAtLabel={gpsUpdatedAtLabel}
        orderStatus={order.status}
        reason="Configure a chave VITE_GOOGLE_MAPS_API_KEY nas variáveis de ambiente para exibir o mapa incorporado em tempo real."
      />
    );
  }

  return (
    <div className="space-y-2.5">
      {/* Top Route Telemetry Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#FAF6FC] border border-[#E4D5EC] text-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          {order.status === 'delivering' ? (
            <span
              className={`inline-flex items-center gap-1.5 font-bold ${
                courierHasLiveGps ? 'text-[#065F46]' : 'text-[#B45309]'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  courierHasLiveGps ? 'bg-[#10B981] animate-pulse' : 'bg-[#F59E0B]'
                }`}
              />
              <span>
                {courierHasLiveGps
                  ? mode === 'customer'
                    ? `${courierLabel} a caminho (ao vivo)`
                    : 'GPS em tempo real ativo'
                  : 'Em entrega · Aguardando GPS'}
              </span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 font-bold text-[#4A0E78]">
              <RouteIcon className="w-3.5 h-3.5 text-[#E11D48]" />
              <span>Trajeto automático pronto</span>
            </span>
          )}

          {distanceLabel && (
            <span className="px-2 py-0.5 rounded-md bg-white border border-[#E4D5EC] font-bold text-[#2E0B46] tabular-nums">
              {distanceLabel}
            </span>
          )}
          {durationLabel && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-[#E4D5EC] font-semibold text-[#4A0E78] tabular-nums">
              <Clock className="w-3 h-3 text-[#E11D48]" />
              <span>{durationLabel}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {gpsUpdatedAtLabel && (
            <span className="text-[11px] text-[#6E5B7B] tabular-nums">
              GPS {gpsUpdatedAtLabel}
            </span>
          )}
          <button
            type="button"
            onClick={() => setRecalculateNonce((n) => n + 1)}
            title="Recalcular rota"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-[#E4D5EC] text-[11px] font-bold text-[#4A0E78] hover:bg-[#F4EBF9]"
          >
            <RefreshCw className={`w-3 h-3 ${routeStatus.loading ? 'animate-spin' : ''}`} />
            <span>Rota</span>
          </button>
        </div>
      </div>

      {/* Interactive Google Map */}
      <APIProvider
        apiKey={GOOGLE_MAPS_API_KEY}
        language="pt-BR"
        region="BR"
        libraries={['routes', 'marker']}
      >
        <InteractiveMapShell
          origin={activeOrigin}
          originKey={activeOriginKey}
          destinationAddress={destinationAddress}
          courierLiveCoords={courierLiveCoords}
          courierLabel={courierLabel}
          storeLabel={storeLabel}
          destinationLabel={destinationLabel}
          mode={mode}
          recalculateNonce={recalculateNonce}
          onSummaryChange={setSummary}
          onStatusChange={setRouteStatus}
          directionsHref={directionsHref}
          courierHasLiveGps={courierHasLiveGps}
          gpsUpdatedAtLabel={gpsUpdatedAtLabel}
          orderStatus={order.status}
        />
      </APIProvider>

      {routeStatus.error && (
        <p className="text-[11px] font-medium text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] px-3 py-2 rounded-xl">
          {routeStatus.error}
        </p>
      )}
    </div>
  );
};
