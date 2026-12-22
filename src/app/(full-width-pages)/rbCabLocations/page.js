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

const getMarkerIconUrl = (cab, tab) => {
  if (tab === "operator") {
    if (cab.booked_status === "booked") return "/images/car_icon_yellow.svg";
    if (cab.cab_status !== "verified") return "/images/car_icon_orange.svg";
    if (cab.localOn || cab.interCityOn) return "/images/car_icon_green.svg";
    return "/images/car_icon.svg";
  }

  if (cab.ride_status === "free" || cab.ride_status === "rest") {
    return "/images/car_icon_green.svg";
  }
  if (cab.ride_status === "Probabal") return "/images/car_icon_yellow.svg";
  if (cab.ride_status === "booked") return "/images/car_icon.svg";
  return "/images/car_icon_orange.svg";
};

const CabLocationsMap = () => {
  const router = useRouter();
  const mapRef = useRef(null);

  const [tab, setTab] = useState("all");
  const [cabLocations, setCabLocations] = useState([]);
  const [nextAvailableCabLocation, setNextAvailableCabLocation] = useState([]);
  const [operatorCabLocations, setOperatorCabLocations] = useState([]);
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

  useEffect(() => {
    fetchOperatorCabLocations();
    fetchRBCabLocations();
    fetchNextAvailableCabLocations();
  }, [
    fetchOperatorCabLocations,
    fetchRBCabLocations,
    fetchNextAvailableCabLocations,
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

  const markerSize = useMemo(() => {
    if (!isLoaded || typeof window === "undefined" || !window.google?.maps) {
      return undefined;
    }
    return {
      scaledSize: new window.google.maps.Size(40, 40),
      anchor: new window.google.maps.Point(20, 20),
    };
  }, [isLoaded]);

  const renderPopupContent = (cab) => {
    const driver =
      cab.driver_details_json || cab.cab_driver_details || null;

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
              src="/images/car.svg"
              alt="Cab Icon"
              style={{ width: 30, height: 30 }}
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
            {visibleCabs.map(({ cab, position }, index) => (
              <MarkerF
                key={`${tab}-${cab.id || cab.cab_reg || cab.registration_no || index}`}
                position={position}
                title={`Cab Number: ${
                  cab.cab_reg || cab.registration_no || "N/A"
                }\nStatus: ${cab.cab_status || "N/A"}`}
                icon={{
                  url: getMarkerIconUrl(cab, tab),
                  ...(markerSize || {}),
                }}
                onClick={() => setSelectedCab({ cab, position })}
              />
            ))}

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
