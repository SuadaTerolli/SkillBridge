import {
  APIProvider,
  Map,
  MapMouseEvent,
  Marker,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { useEffect, useRef } from 'react';

type Props = {
  latitude: string;
  longitude: string;
  onLocationChange: (lat: string, lng: string) => void;
  /** Pixel height of the bounded wrapper. Defaults to 360 on web. */
  height?: number;
};

const GOOGLE_MAPS_API_KEY = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY!;


export default function BusinessLocationMap({
  latitude,
  longitude,
  onLocationChange,
  height = 360,
}: Props) {
  const lat = latitude ? Number(latitude) : 41.3275;
  const lng = longitude ? Number(longitude) : 19.8189;

  const position = { lat, lng };

  const handleClick = (event: MapMouseEvent) => {
    if (!event.detail.latLng) return;

    const clickedLat = event.detail.latLng.lat;
    const clickedLng = event.detail.latLng.lng;

    onLocationChange(clickedLat.toString(), clickedLng.toString());
  };

  return (
    // Wrap in a fixed-height div so the Map element has a bounded
    // box to fill — the parent on this page no longer sets a height
    // since BusinessLocationMap drives its own.
    <div style={{ width: '100%', height, overflow: 'hidden' }}>
      <APIProvider apiKey={GOOGLE_MAPS_API_KEY}>
        <Map
          style={{ width: '100%', height: '100%' }}
          defaultCenter={position}
          defaultZoom={15}
          gestureHandling="greedy"
          zoomControl
          mapTypeControl
          streetViewControl={false}
          fullscreenControl
          onClick={handleClick}
        >
          <SearchBox onLocationChange={onLocationChange} />
          <Marker position={position} />
        </Map>
      </APIProvider>
    </div>
  );
}

function SearchBox({
  onLocationChange,
}: {
  onLocationChange: (lat: string, lng: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const map = useMap();
  const placesLibrary = useMapsLibrary('places');

  useEffect(() => {
    if (!placesLibrary || !inputRef.current || !map) return;

    const autocomplete = new placesLibrary.Autocomplete(inputRef.current, {
      fields: ['geometry', 'name', 'formatted_address'],
    });

    autocomplete.addListener('place_changed', () => {
      const place = autocomplete.getPlace();

      if (!place.geometry?.location) return;

      const lat = place.geometry.location.lat();
      const lng = place.geometry.location.lng();

      onLocationChange(lat.toString(), lng.toString());

      map.panTo({ lat, lng });
      map.setZoom(17);
    });
  }, [placesLibrary, map, onLocationChange]);

  return (
    <div
      style={{
        position: 'absolute',
        top: 58,
        left: 12,
        zIndex: 10,
        width: 320,
        maxWidth: '55%',
      }}
    >
      <input
        ref={inputRef}
        placeholder="Search street or business location..."
        style={{
          width: '100%',
          height: 38,
          borderRadius: 8,
          border: '1px solid #E1E4EA',
          padding: '0 12px',
          fontSize: 13,
          outline: 'none',
          backgroundColor: 'white',
          boxShadow: '0 2px 6px rgba(0,0,0,0.2)',
        }}
      />
    </div>
  );
}