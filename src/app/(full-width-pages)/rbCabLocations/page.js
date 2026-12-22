"use client";
import React, { useEffect, useState, useRef, useMemo, useCallback } from "react";
import {
  GoogleMap,
  MarkerF,
  InfoWindowF,
  useJsApiLoader,
} from "@react-google-maps/api";

import { apiClient } from "@/app/lib/apiClient";
import { toast } from "react-toastify";
import Image from "next/image";
import { useRouter } from "next/navigation";

const DEFAULT_CENTER = { lat: 25.6209, lng: 85.0441 }; // Default to Patna
const MAP_CONTAINER_STYLE = {
  width: "100%",
  height: "90vh",
  borderRadius: "8px",
};

const TAB_OPTIONS = [
  { label: "All jaiBabaji Cabs", value: "all" },
  { label: "Available jaiBabaji Cabs", value: "available" },
  { label: "Next Available jaiBabaji Cabs", value: "nextAvailable" },
  { label: "Probable jaiBabaji Cabs", value: "probable" },
  { label: "All Operator", value: "operator" },
];

const parseCoordinates = (rawCoords) => {
  if (!Array.isArray(rawCoords) || rawCoords.length < 2) return null;
  const first = Number(rawCoords[0]);
  const second = Number(rawCoords[1]);
  if (!Number.isFinite(first) || !Number.isFinite(second)) return null;
  if (first === 0 && second === 0) return null;

  // Standard GeoJSON is [lng, lat], but guard against swapped [lat, lng] in India
  let lng = first;
  let lat = second;
  if (Math.abs(first) <= 38 && Math.abs(second) >= 65) {
    lat = first;
    lng = second;
  }

  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
};

const getCabPosition = (cab, tab) => {
  const gpsCoords =
    cab?.cab_gps_data?.coordinates || cab?.cab_gps_data?.location?.coordinates;

  if (tab === "nextAvailable") {
    const destCoords =
      cab?.json_cab_avability_details?.customer_destination_coordinate
        ?.coordinates;
    return parseCoordinates(destCoords) || parseCoordinates(gpsCoords);
  }

  return parseCoordinates(gpsCoords);
};

const STATUS_HEX = {
  green: "#16A34A",
  yellow: "#EAB308",
  orange: "#EA580C",
  default: "#2563EB",
};

const CAR_ICON_BY_COLOR = {
  green: "/images/car_icon_green.svg",
  yellow: "/images/car_icon_yellow.svg",
  orange: "/images/car_icon_orange.svg",
  default: "/images/car_icon.svg",
};

const VEHICLE_LABELS = {
  bike: "Bike",
  auto: "Auto",
  erickshaw: "E-Rickshaw",
  cab: "Cab",
};

const buildVehicleBadgeSvg = (category, colorHex) => {
  const iconColor = colorHex === STATUS_HEX.yellow ? "#111827" : "#FFFFFF";
  let glyph = "";

  if (category === "bike") {
    glyph = `<g fill="none" stroke="${iconColor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="15" cy="24" r="3.4"/>
      <circle cx="29" cy="24" r="3.4"/>
      <path d="M15 24l4.5-6h6l3.5 6"/>
      <path d="M23.5 14h3.5l-1.5 4"/>
      <path d="M18.5 18l3 6"/>
    </g>`;
  } else if (category === "erickshaw") {
    glyph = `<g fill="none" stroke="${iconColor}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
      <path d="M13 23.5v-7c0-1.8 1.5-3.2 3.3-3.2h11.4c1.8 0 3.3 1.4 3.3 3.2v7H13z" fill="${iconColor}" fill-opacity="0.16"/>
      <path d="M22.8 14.5l-3 4.3h2.6l-1.2 3.6 3.2-4.4h-2.5l.9-3.5z" fill="${iconColor}" stroke="none"/>
      <circle cx="16.5" cy="25.5" r="2.1" fill="${iconColor}" stroke="none"/>
      <circle cx="27.5" cy="25.5" r="2.1" fill="${iconColor}" stroke="none"/>
      <path d="M13 23.5h18"/>
    </g>`;
  } else {
    glyph = `<g fill="none" stroke="${iconColor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M14 23v-6.5c0-2 1.6-3.5 3.6-3.5h8.8c2 0 3.6 1.5 3.6 3.5V23H14z" fill="${iconColor}" fill-opacity="0.18"/>
      <rect x="17" y="15.5" width="10" height="4" rx="1"/>
      <circle cx="17" cy="25" r="2.2" fill="${iconColor}" stroke="none"/>
      <circle cx="27" cy="25" r="2.2" fill="${iconColor}" stroke="none"/>
      <path d="M14 23h16"/>
    </g>`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="44" height="48" viewBox="0 0 44 48">
    <path d="M22 46l-6-8h12l-6 8z" fill="${colorHex}" stroke="#FFFFFF" stroke-width="1.5" stroke-linejoin="round"/>
    <circle cx="22" cy="20" r="16" fill="${colorHex}" stroke="#FFFFFF" stroke-width="2.5"/>
    ${glyph}
  </svg>`;
};

const toSvgDataUrl = (svg) =>
  `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;

const getVehicleTypeLabel = (cab, cabTypeMap) => {
  const mapped =
    cabTypeMap?.[cab?.cab_type] ||
    cabTypeMap?.[cab?.cab_type_id] ||
    "";
  return (
    mapped ||
    cab?.cab_type_name ||
    cab?.vehicle_type ||
    (typeof cab?.cab_type === "string" && Number.isNaN(Number(cab.cab_type))
      ? cab.cab_type
      : "") ||
    ""
  );
};

const getVehicleCategory = (cab, cabTypeMap) => {
  const combined = [
    getVehicleTypeLabel(cab, cabTypeMap),
    cab?.vehicle_category,
    cab?.category,
    cab?.cab_name,
    cab?.cab_model,
    cab?.service_type,
    cab?.make_name,
    cab?.make_model,
    cab?.cab_type_details?.cab_type,
    cab?.vehicle_details?.type,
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

const getMarkerColorKey = (cab, tab) => {
  if (tab === "operator") {
    if (cab.booked_status === "booked") return "yellow";
    if (cab.cab_status !== "verified") return "orange";
    if (cab.localOn || cab.interCityOn) return "green";
    return "default";
  }

  if (cab.ride_status === "free" || cab.ride_status === "rest") return "green";
  if (cab.ride_status === "Probabal") return "yellow";
  if (cab.ride_status === "booked") return "default";
  return "orange";
};

const getMarkerIconConfig = (cab, tab, cabTypeMap) => {
  const category = getVehicleCategory(cab, cabTypeMap);
  const colorKey = getMarkerColorKey(cab, tab);

  if (category === "cab") {
    return {
      url: CAR_ICON_BY_COLOR[colorKey],
      category,
      isBadge: false,
    };
  }

  return {
    url: toSvgDataUrl(buildVehicleBadgeSvg(category, STATUS_HEX[colorKey])),
    category,
    isBadge: true,
  };
};

const CabLocationsMap = () => {
  const router = useRouter();
  const mapRef = useRef(null);

  const [tab, setTab] = useState("all");
  const [cabLocations, setCabLocations] = useState([]);
  const [nextAvailableCabLocation, setNextAvailableCabLocation] = useState([]);
  const [operatorCabLocations, setOperatorCabLocations] = useState([]);
  const [cabTypeMap, setCabTypeMap] = useState({});
  const [query, setQuery] = useState("");
  const [selectedCab, setSelectedCab] = useState(null);

  const googleMapsApiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || "";

  const { isLoaded, loadError } = useJsApiLoader({
    id: "google-map-script",
    googleMapsApiKey,
  });

  const fetchRBCabLocations = useCallback(async () => {
    try {
      const response = await apiClient(
        "GET",
        "/rb_cabs/getAllRbCabsWithDriver"
      );
      if (response.success) {
        setCabLocations(response.data || []);
      } else {
        toast.error("Error fetching RB cab locations: " + response.message);
      }
    } catch (error) {
      console.error("Failed to fetch cab locations", error);
    }
  }, []);

  const fetchNextAvailableCabLocations = useCallback(async () => {
    try {
      const response = await apiClient(
        "GET",
        "/rb_cabs/rbNextAvailabilityCabList"
      );
      if (response.success) {
        setNextAvailableCabLocation(response.data || []);
      } else {
        toast.error(
          "Error fetching Next Available RB cab locations: " + response.message
        );
      }
    } catch (error) {
      console.error("Failed to fetch cab locations", error);
    }
  }, []);

  const fetchOperatorCabLocations = useCallback(async () => {
    try {
      const response = await apiClient("GET", "/fleet/getAllOperatorList");
      if (response.success) {
        setOperatorCabLocations(response.data || []);
      } else {
        toast.error(
          "Error fetching operator cab locations: " + response.message
        );
      }
    } catch (error) {
      console.error("Failed to fetch cab locations", error);
    }
  }, []);

  const fetchCabTypeList = useCallback(async () => {
    try {
      const response = await apiClient("GET", "/rb_cabs/getCabTypeList");
      if (response?.success && Array.isArray(response.data)) {
        const map = {};
        response.data.forEach((item) => {
          if (item?.id != null && item?.cab_type) {
            map[item.id] = item.cab_type;
          }
        });
        setCabTypeMap(map);
      }
    } catch (error) {
      console.error("Failed to fetch cab type list", error);
    }
  }, []);

  useEffect(() => {
    fetchOperatorCabLocations();
    fetchRBCabLocations();
    fetchNextAvailableCabLocations();
    fetchCabTypeList();
  }, [
    fetchOperatorCabLocations,
    fetchRBCabLocations,
    fetchNextAvailableCabLocations,
    fetchCabTypeList,
  ]);

  const getCount = (label) => {
    if (label === "all") return cabLocations.length || 0;
    if (label === "operator") {
      return operatorCabLocations.filter((cab) => cab.driver_id).length || 0;
    }
    if (label === "available") {
      return (
        cabLocations.filter(
          (cab) => cab.ride_status === "free" || cab.ride_status === "rest"
        ).length || 0
      );
    }
    if (label === "nextAvailable") return nextAvailableCabLocation.length || 0;
    if (label === "probable") {
      return (
        cabLocations.filter((cab) => cab.ride_status === "Probabal").length || 0
      );
    }
    return 0;
  };

  const tabCabs = useMemo(() => {
    switch (tab) {
      case "all":
        return cabLocations;
      case "operator":
        return operatorCabLocations.filter((cab) => cab.driver_id);
      case "available":
        return cabLocations.filter(
          (cab) => cab.ride_status === "free" || cab.ride_status === "rest"
        );
      case "probable":
        return cabLocations.filter((cab) => cab.ride_status === "Probabal");
      case "nextAvailable":
        return nextAvailableCabLocation;
      default:
        return [];
    }
  }, [tab, cabLocations, operatorCabLocations, nextAvailableCabLocation]);

  const visibleCabs = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    const filtered = !trimmed
      ? tabCabs
      : tabCabs.filter((cab) => {
          const regNo = cab.registration_no?.toLowerCase() || "";
          const cabReg = cab.cab_reg?.toLowerCase() || "";
          const driverName =
            cab.driver_details_json?.full_name?.toLowerCase() ||
            cab.cab_driver_details?.driverName?.toLowerCase() ||
            "";

          if (
            regNo.includes(trimmed) ||
            cabReg.includes(trimmed) ||
            driverName.includes(trimmed)
          ) {
            return true;
          }

          if (
            (cabReg && cabReg.slice(-4) === trimmed) ||
            (regNo && regNo.slice(-4) === trimmed)
          ) {
            return true;
          }

          return false;
        });

    return filtered
      .map((cab) => ({
        cab,
        position: getCabPosition(cab, tab),
      }))
      .filter((item) => item.position !== null);
  }, [tabCabs, query, tab]);

  useEffect(() => {
    setQuery("");
    setSelectedCab(null);
  }, [tab]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed || !mapRef.current || visibleCabs.length === 0) return;

    const target = visibleCabs[0].position;
    mapRef.current.panTo(target);
    mapRef.current.setZoom(15);
  }, [query, visibleCabs]);

  const onMapLoad = useCallback((map) => {
    mapRef.current = map;
  }, []);

  const onMapUnmount = useCallback(() => {
    mapRef.current = null;
  }, []);

  const handleClick = () => {
    router.push("/");
  };

  const markerSizes = useMemo(() => {
    if (!isLoaded || typeof window === "undefined" || !window.google?.maps) {
      return { cab: {}, badge: {} };
    }
    return {
      cab: {
        scaledSize: new window.google.maps.Size(40, 40),
        anchor: new window.google.maps.Point(20, 20),
      },
      badge: {
        scaledSize: new window.google.maps.Size(40, 44),
        anchor: new window.google.maps.Point(20, 42),
      },
    };
  }, [isLoaded]);

  const renderPopupContent = (cab) => {
    const driver =
      cab.driver_details_json || cab.cab_driver_details || null;
    const category = getVehicleCategory(cab, cabTypeMap);
    const vehicleTypeLabel = getVehicleTypeLabel(cab, cabTypeMap);
    const badgeColor = STATUS_HEX[getMarkerColorKey(cab, tab)];
    const popupIconSrc =
      category === "cab"
        ? "/images/car.svg"
        : toSvgDataUrl(buildVehicleBadgeSvg(category, badgeColor));

    const statusClass =
      cab.ride_status === "free"
        ? "bg-yellow-500 text-black rounded-full"
        : cab.ride_status === "booked"
        ? "bg-[#08875D] text-white rounded-full"
        : "bg-red-500 text-white rounded-full";

    const statusLabel =
      cab.ride_status === "free"
        ? "Free"
        : cab.ride_status === "booked"
        ? "On-Ride..."
        : "Leave";

    const detailsHref =
      tab === "operator"
        ? `/fleetManagement/cabDetailsVerification?id=${cab.id}`
        : `/driverForm/rodYaanDriverWallet/${driver?.id || cab.driver_id}`;

    return (
      <div className="rounded bg-white text-black min-w-[260px]">
        <div className="flex justify-between items-center border-b gap-4">
          <div className="flex items-center gap-4 py-2 pl-2">
            <img
              src={popupIconSrc}
              alt={`${VEHICLE_LABELS[category]} Icon`}
              style={{ width: 32, height: 32 }}
            />
            <div className="flex flex-col gap-[2px]">
              <div className="flex flex-col">
                <div className="flex gap-[5px] items-center">
                  <span
                    className={`rounded-full w-2 h-2 ${
                      cab.is_local === "yes" || cab.localOn
                        ? "bg-green-600"
                        : "bg-red-600"
                    }`}
                  >
                    &nbsp;
                  </span>
                  <span className="font-bold">
                    {cab.cab_reg || cab.registration_no || "N/A"}
                  </span>
                  <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                    {VEHICLE_LABELS[category]}
                    {vehicleTypeLabel &&
                    vehicleTypeLabel.toLowerCase() !== category
                      ? ` • ${vehicleTypeLabel}`
                      : ""}
                  </span>
                </div>
                <div className="text-gray-500">
                  {cab.cab_model || "N/A"} - {cab.cab_name || "N/A"}
                </div>
              </div>
              {tab === "nextAvailable" && (
                <div className="flex flex-col">
                  <span className="font-bold">
                    City: {cab.json_cab_avability_details?.city_name || "N/A"}
                  </span>
                  <span className="font-bold">
                    Time:{" "}
                    {cab.json_cab_avability_details?.Next_avilable_time ||
                      "N/A"}
                  </span>
                </div>
              )}
            </div>
          </div>
          <div className="pr-4 flex">
            <span className={`${statusClass} font-semibold px-2.5 py-1.5`}>
              {statusLabel}
            </span>
          </div>
        </div>

        {driver && (
          <div className="flex justify-between items-center border-b gap-4">
            <div className="flex items-center gap-4 py-2 pl-2">
              <span className="font-bold">
                {driver.full_name || driver.driverName || "N/A"}
              </span>
            </div>
            <div className="pr-4 flex">
              <span className="font-bold">
                {driver.mobile_no || driver?.driverMobile || "N/A"}
              </span>
            </div>
          </div>
        )}

        <div className="flex justify-between items-center">
          <div className="py-2 px-4">
            <span className="text-gray-500">Last Ride:</span>{" "}
            <span className="font-bold">{cab.cab_status || "N/A"}</span>
          </div>
          {(driver || cab.driver_id) && (
            <div className="text-[#2F6FED] py-2 px-4 cursor-pointer hover:underline">
              <a href={detailsHref} target="_blank" rel="noopener noreferrer">
                View more Details...
              </a>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="w-full px-4">
      <div className="flex items-center justify-between gap-2">
        <div
          className="w-full bg-white flex justify-between px-4 py-4 border-b shadow md:flex-row flex-col"
          style={{ minHeight: "68px" }}
        >
          <button onClick={handleClick} className="px-3">
            <div className="flex gap-2">
              <div>
                <span className="font-bold text-black text-2xl">rod</span>
                <span className="text-2xl font-bold bg-gradient-to-br from-[#FFC403] to-[#e96303] bg-clip-text text-transparent">
                  Yaan
                </span>
              </div>
            </div>
          </button>
          {TAB_OPTIONS.map((tabOpt) => (
            <button
              key={tabOpt.value}
              onClick={() => setTab(tabOpt.value)}
              className={`flex items-center w-full justify-center font-medium transition px-2 py-3 mx-2 ${
                tab === tabOpt.value
                  ? "bg-gradient-to-r from-[#2882F6] to-[#1667DD] text-white rounded-[1rem] shadow-lg"
                  : "bg-transparent text-gray-700"
              }`}
            >
              <span className="mr-2">{tabOpt.label}</span>
              {tab === tabOpt.value ? (
                <span className="bg-white/30 rounded-full px-4 py-2 text-white text-xs font-bold ml-1">
                  {getCount(tabOpt.value)}
                </span>
              ) : (
                <span className="px-4 py-2 text-xs font-semibold ml-1 bg-gradient-to-r from-[#2882F6] to-[#1667DD] text-white rounded-[1rem] shadow-lg">
                  {getCount(tabOpt.value)}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Map Container */}
      <div className="overflow-auto max-h-[90vh] relative mt-2 rounded-lg">
        <div className="absolute flex justify-between gap-4 items-center top-[20px] right-[15px] z-20">
          <div className="rounded bg-white text-black border-[#40404080] flex gap-1 items-center shadow-md">
            <Image
              src="/images/search-icon.svg"
              alt="Search Icon"
              width={30}
              height={30}
            />
            <input
              type="text"
              placeholder="Search Cab..."
              className="p-2 bg-white text-[1rem] border-0 focus:outline-none"
              name="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </div>

        <div className="absolute bottom-[20px] left-[15px] z-20 bg-white/95 text-black px-3 py-2 rounded-lg shadow-md border border-gray-200 flex items-center gap-3 text-xs font-medium">
          <div className="flex items-center gap-1">
            <img src="/images/car_icon_green.svg" alt="Cab" className="w-4 h-6 object-contain" />
            <span>Cab</span>
          </div>
          <div className="flex items-center gap-1">
            <img
              src={toSvgDataUrl(buildVehicleBadgeSvg("auto", STATUS_HEX.green))}
              alt="Auto"
              className="w-5 h-5 object-contain"
            />
            <span>Auto</span>
          </div>
          <div className="flex items-center gap-1">
            <img
              src={toSvgDataUrl(
                buildVehicleBadgeSvg("erickshaw", STATUS_HEX.green)
              )}
              alt="E-Rickshaw"
              className="w-5 h-5 object-contain"
            />
            <span>E-Rickshaw</span>
          </div>
          <div className="flex items-center gap-1">
            <img
              src={toSvgDataUrl(buildVehicleBadgeSvg("bike", STATUS_HEX.green))}
              alt="Bike"
              className="w-5 h-5 object-contain"
            />
            <span>Bike</span>
          </div>
        </div>

        {!googleMapsApiKey ? (
          <div className="w-full h-[90vh] flex items-center justify-center bg-gray-50 text-red-600 font-medium rounded-lg">
            Google Maps API key missing. Set NEXT_PUBLIC_GOOGLE_MAPS_API_KEY.
          </div>
        ) : loadError ? (
          <div className="w-full h-[90vh] flex items-center justify-center bg-gray-50 text-red-600 font-medium rounded-lg">
            Failed to load Google Maps. Check API key and Maps JavaScript API
            settings.
          </div>
        ) : !isLoaded ? (
          <div className="w-full h-[90vh] flex items-center justify-center bg-gray-50 text-gray-600 font-medium rounded-lg">
            Loading map...
          </div>
        ) : (
          <GoogleMap
            mapContainerStyle={MAP_CONTAINER_STYLE}
            center={DEFAULT_CENTER}
            zoom={12}
            onLoad={onMapLoad}
            onUnmount={onMapUnmount}
            onClick={() => setSelectedCab(null)}
            options={{
              streetViewControl: false,
              mapTypeControl: false,
              fullscreenControl: true,
            }}
          >
            {visibleCabs.map(({ cab, position }, index) => {
              const iconConfig = getMarkerIconConfig(cab, tab, cabTypeMap);
              return (
                <MarkerF
                  key={`${tab}-${cab.id || cab.cab_reg || cab.registration_no || index}`}
                  position={position}
                  title={`${VEHICLE_LABELS[iconConfig.category]}: ${
                    cab.cab_reg || cab.registration_no || "N/A"
                  }\nStatus: ${cab.cab_status || "N/A"}`}
                  icon={{
                    url: iconConfig.url,
                    ...(iconConfig.isBadge
                      ? markerSizes.badge
                      : markerSizes.cab),
                  }}
                  onClick={() => setSelectedCab({ cab, position })}
                />
              );
            })}

            {selectedCab && (
              <InfoWindowF
                position={selectedCab.position}
                onCloseClick={() => setSelectedCab(null)}
              >
                {renderPopupContent(selectedCab.cab)}
              </InfoWindowF>
            )}
          </GoogleMap>
        )}
      </div>
    </div>
  );
};

export default CabLocationsMap;
