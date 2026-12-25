"use client";
import React, { useEffect, useState, useRef, useMemo, useCallback } from "react";
import {
  GoogleMap,
  MarkerF,
  DirectionsRenderer,
  useJsApiLoader,
} from "@react-google-maps/api";

const DEFAULT_CENTER = { lat: 25.6209, lng: 85.0441 }; // Patna fallback
const CONTAINER_STYLE = {
  width: "100%",
  height: "384px",
};

const parseCoordinates = (rawCoords) => {
  if (!Array.isArray(rawCoords) || rawCoords.length < 2) return null;
  const first = Number(rawCoords[0]);
  const second = Number(rawCoords[1]);
  if (!Number.isFinite(first) || !Number.isFinite(second)) return null;
  if (first === 0 && second === 0) return null;

  // Standard GeoJSON is [lng, lat], guard against swapped [lat, lng] in India
  let lng = first;
  let lat = second;
  if (Math.abs(first) <= 38 && Math.abs(second) >= 65) {
    lat = first;
    lng = second;
  }

  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
};

const getVehicleCategory = (cab, fallbackType = "") => {
  const combined = [
    fallbackType,
    cab?.cab_type_name,
    cab?.vehicle_type,
    typeof cab?.cab_type === "string" && Number.isNaN(Number(cab.cab_type))
      ? cab.cab_type
      : "",
    cab?.vehicle_category,
    cab?.category,
    cab?.cab_name,
    cab?.cab_model,
    cab?.service_type,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  if (
    /\b(bike|scooty|scooter|motorcycle|moto|2[- ]?wheeler|two[- ]?wheeler|splendor|pulsar|activa|apache|bullet|yamaha|shine|platina|hf ?deluxe|raider|access|jupiter|ntorq)\b/.test(
      combined
    )
  ) {
    return "bike";
  }

  if (
    /\b(e[-_ ]?rickshaw|e[-_ ]?rikshaw|e[-_ ]?riksha|e[-_ ]?ricksha|erickshaw|erikshaw|eriksha|ericksha|toto|electric[-_ ]?(auto|rickshaw|riksha)|battery[-_ ]?(auto|rickshaw|riksha)|ev[-_ ]?(auto|rickshaw|riksha))\b/.test(
      combined
    )
  ) {
    return "erickshaw";
  }

  if (
    /\b(auto|rickshaw|rikshaw|riksha|3[- ]?wheeler|three[- ]?wheeler|tuk[- ]?tuk|ape|bajaj ?re|piaggio|treo|tempo)\b/.test(
      combined
    )
  ) {
    return "auto";
  }

  return "cab";
};

const buildBadgeSvgUrl = (category, colorHex = "#16A34A") => {
  let glyph = "";
  if (category === "bike") {
    glyph = `<g fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="15" cy="24" r="3.4"/>
      <circle cx="29" cy="24" r="3.4"/>
      <path d="M15 24l4.5-6h6l3.5 6"/>
      <path d="M23.5 14h3.5l-1.5 4"/>
      <path d="M18.5 18l3 6"/>
    </g>`;
  } else if (category === "erickshaw") {
    glyph = `<g fill="none" stroke="#FFFFFF" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
      <path d="M13 23.5v-7c0-1.8 1.5-3.2 3.3-3.2h11.4c1.8 0 3.3 1.4 3.3 3.2v7H13z" fill="#FFFFFF" fill-opacity="0.16"/>
      <path d="M22.8 14.5l-3 4.3h2.6l-1.2 3.6 3.2-4.4h-2.5l.9-3.5z" fill="#FFFFFF" stroke="none"/>
      <circle cx="16.5" cy="25.5" r="2.1" fill="#FFFFFF" stroke="none"/>
      <circle cx="27.5" cy="25.5" r="2.1" fill="#FFFFFF" stroke="none"/>
      <path d="M13 23.5h18"/>
    </g>`;
  } else {
    glyph = `<g fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M14 23v-6.5c0-2 1.6-3.5 3.6-3.5h8.8c2 0 3.6 1.5 3.6 3.5V23H14z" fill="#FFFFFF" fill-opacity="0.18"/>
      <rect x="17" y="15.5" width="10" height="4" rx="1"/>
      <circle cx="17" cy="25" r="2.2" fill="#FFFFFF" stroke="none"/>
      <circle cx="27" cy="25" r="2.2" fill="#FFFFFF" stroke="none"/>
      <path d="M14 23h16"/>
    </g>`;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="44" height="48" viewBox="0 0 44 48">
    <path d="M22 46l-6-8h12l-6 8z" fill="${colorHex}" stroke="#FFFFFF" stroke-width="1.5" stroke-linejoin="round"/>
    <circle cx="22" cy="20" r="16" fill="${colorHex}" stroke="#FFFFFF" stroke-width="2.5"/>
    ${glyph}
  </svg>`;

  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
};

const LiveRideMap = ({
  rideDetails,
  cabData,
  cabCoords,
  cabTypeFallback,
  hasAssignedCab,
  onRouteMetrics,
  overlay,
}) => {
  const mapRef = useRef(null);
  const [directions, setDirections] = useState(null);

  const googleMapsApiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || "";

  const { isLoaded, loadError } = useJsApiLoader({
    id: "google-map-script",
    googleMapsApiKey,
  });

  const sourcePos = useMemo(
    () =>
      parseCoordinates(rideDetails?.booking_source_coordinates?.coordinates),
    [rideDetails?.booking_source_coordinates?.coordinates]
  );

  const destinationPos = useMemo(
    () =>
      parseCoordinates(
        rideDetails?.booking_destination_coordinates?.coordinates
      ),
    [rideDetails?.booking_destination_coordinates?.coordinates]
  );

  const cabPos = useMemo(() => parseCoordinates(cabCoords), [cabCoords]);

  const statusLower = rideDetails?.status?.toLowerCase() || "";
  const isActiveTrip =
    statusLower !== "completed" && statusLower !== "cancelled";
  const isEnRouteToDrop =
    statusLower === "arrived" || statusLower === "started";

  const routeOrigin = cabPos || sourcePos;
  const routeTarget = isEnRouteToDrop
    ? destinationPos
    : isActiveTrip
    ? sourcePos
    : destinationPos;

  const initialCenter = cabPos || sourcePos || destinationPos || DEFAULT_CENTER;

  const onMapLoad = useCallback((map) => {
    mapRef.current = map;
  }, []);

  const onMapUnmount = useCallback(() => {
    mapRef.current = null;
  }, []);

  useEffect(() => {
    if (!isLoaded || !mapRef.current || typeof window === "undefined") return;
    if (!window.google?.maps) return;

    const points = [cabPos, sourcePos, destinationPos].filter(Boolean);
    if (points.length === 0) return;

    if (points.length === 1) {
      mapRef.current.panTo(points[0]);
      mapRef.current.setZoom(14);
      return;
    }

    const bounds = new window.google.maps.LatLngBounds();
    points.forEach((pt) => bounds.extend(pt));
    mapRef.current.fitBounds(bounds, 60);
  }, [isLoaded, cabPos, sourcePos, destinationPos]);

  useEffect(() => {
    if (!isLoaded || typeof window === "undefined" || !window.google?.maps) {
      return;
    }
    if (!routeOrigin || !routeTarget) {
      setDirections(null);
      return;
    }
    if (
      routeOrigin.lat === routeTarget.lat &&
      routeOrigin.lng === routeTarget.lng
    ) {
      setDirections(null);
      return;
    }
    if (!isActiveTrip && !destinationPos) {
      setDirections(null);
      return;
    }

    let cancelled = false;
    const service = new window.google.maps.DirectionsService();
    service.route(
      {
        origin: routeOrigin,
        destination: routeTarget,
        travelMode: window.google.maps.TravelMode.DRIVING,
      },
      (result, status) => {
        if (cancelled) return;
        if (status === "OK" && result) {
          setDirections(result);
          const leg = result.routes?.[0]?.legs?.[0];
          if (leg && isActiveTrip && hasAssignedCab && onRouteMetrics) {
            const distKm = leg.distance?.value
              ? leg.distance.value / 1000
              : 0;
            const timeHrs = leg.duration?.value
              ? leg.duration.value / 3600
              : 0;
            onRouteMetrics(distKm, timeHrs);
          }
        } else {
          setDirections(null);
        }
      }
    );

    return () => {
      cancelled = true;
    };
  }, [
    isLoaded,
    routeOrigin?.lat,
    routeOrigin?.lng,
    routeTarget?.lat,
    routeTarget?.lng,
    isActiveTrip,
    hasAssignedCab,
    destinationPos,
    onRouteMetrics,
  ]);

  const vehicleCategory = useMemo(
    () => getVehicleCategory(cabData, cabTypeFallback),
    [cabData, cabTypeFallback]
  );

  const vehicleMarkerIcon = useMemo(() => {
    if (!isLoaded || typeof window === "undefined" || !window.google?.maps) {
      return undefined;
    }
    if (vehicleCategory === "cab") {
      return {
        url: "/images/car_icon.svg",
        scaledSize: new window.google.maps.Size(40, 40),
        anchor: new window.google.maps.Point(20, 20),
      };
    }
    return {
      url: buildBadgeSvgUrl(vehicleCategory),
      scaledSize: new window.google.maps.Size(40, 44),
      anchor: new window.google.maps.Point(20, 42),
    };
  }, [isLoaded, vehicleCategory]);

  if (!googleMapsApiKey) {
    return (
      <div className="min-h-96 w-full flex items-center justify-center bg-gray-50 text-red-600 text-sm font-medium relative">
        Google Maps API key missing. Set NEXT_PUBLIC_GOOGLE_MAPS_API_KEY.
        {overlay}
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="min-h-96 w-full flex items-center justify-center bg-gray-50 text-red-600 text-sm font-medium relative">
        Failed to load Google Maps. Check API key and Maps JavaScript API
        settings.
        {overlay}
      </div>
    );
  }

  if (!isLoaded) {
    return (
      <div className="min-h-96 w-full flex items-center justify-center bg-gray-50 text-gray-600 text-sm font-medium relative">
        Loading map...
        {overlay}
      </div>
    );
  }

  return (
    <div className="min-h-96 w-full relative">
      {overlay}
      <GoogleMap
        mapContainerStyle={CONTAINER_STYLE}
        center={initialCenter}
        zoom={14}
        onLoad={onMapLoad}
        onUnmount={onMapUnmount}
        options={{
          streetViewControl: false,
          mapTypeControl: false,
          fullscreenControl: true,
        }}
      >
        {directions && (
          <DirectionsRenderer
            directions={directions}
            options={{
              suppressMarkers: true,
              polylineOptions: {
                strokeColor: "#111827",
                strokeWeight: 4,
                strokeOpacity: 0.85,
              },
            }}
          />
        )}

        {cabPos && (
          <MarkerF
            position={cabPos}
            icon={vehicleMarkerIcon}
            title={`Cab Number: ${
              cabData?.cab_reg || cabData?.registration_no || "N/A"
            }\nStatus: ${cabData?.cab_status || "N/A"}`}
            zIndex={30}
          />
        )}

        {sourcePos && (
          <MarkerF
            position={sourcePos}
            label={{ text: "P", color: "#FFFFFF", fontWeight: "bold" }}
            title={`Pickup: ${rideDetails?.location_details?.source || ""}`}
            zIndex={20}
          />
        )}

        {destinationPos && (
          <MarkerF
            position={destinationPos}
            label={{ text: "D", color: "#FFFFFF", fontWeight: "bold" }}
            title={`Drop: ${rideDetails?.location_details?.destination || ""}`}
            zIndex={20}
          />
        )}
      </GoogleMap>
    </div>
  );
};

export default LiveRideMap;
