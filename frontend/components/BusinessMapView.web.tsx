/**
 * BusinessMapView — read-only Google Map showing the business's marker.
 *
 * Used on the public business profile (student/businesses/[id], guest, and
 * the business's own /business/profile page) plus the admin user detail
 * view. Renders nothing if either coordinate is missing — the caller can
 * hide the surrounding card by checking the same condition first.
 *
 * The map sits inside a fixed-height container. `height: '100%'` on the
 * inner Map element caused the wrapper to fight the surrounding flex
 * layout — on admin the map row blew up vertically because @vis.gl's
 * Map element reported an "intrinsic" auto height that competed with
 * the parent's `flex:1`. Pinning the container's height in pixels keeps
 * the map "in its own tiny place" regardless of what the rest of the
 * card row does.
 */
import { APIProvider, Map, Marker } from '@vis.gl/react-google-maps';

type Props = {
  latitude: string | number | null | undefined;
  longitude: string | number | null | undefined;
  businessName?: string;
  /** Bounded-box height in pixels. Default 200 — what the surrounding
   *  minHeight on every caller already implied. */
  height?: number;
  /**
   * When true, the wrapper uses absolute fill so the map stretches to
   * fill the entire parent box (which must give us a bounded height).
   * Used on the business-detail pages where the map sits in a flex
   * column alongside a chip grid that may be taller than 200px — with
   * fillParent the map ends at the same baseline as the parallel
   * column. Falls back to the fixed `height` mode when false.
   */
  fillParent?: boolean;
};

const GOOGLE_MAPS_API_KEY = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY!;

export default function BusinessMapView({
  latitude,
  longitude,
  businessName,
  height = 200,
  fillParent = false,
}: Props) {
  const lat =
    latitude === null || latitude === undefined || latitude === ''
      ? null
      : Number(latitude);
  const lng =
    longitude === null || longitude === undefined || longitude === ''
      ? null
      : Number(longitude);

  if (lat === null || lng === null || Number.isNaN(lat) || Number.isNaN(lng)) {
    return null;
  }

  const position = { lat, lng };

  // Two modes:
  //   - fillParent → absolute-fill the parent so the map stretches to
  //     whatever vertical room the surrounding card has reserved (used
  //     by the business-detail pages where the map is parallel to a
  //     taller chip column).
  //   - default     → fixed pixel height, exactly as the caller asked
  //     (used by the business's own profile and admin's compact view).
  const wrapperStyle: React.CSSProperties = fillParent
    ? { position: 'absolute', inset: 0, overflow: 'hidden' }
    : { width: '100%', height, overflow: 'hidden' };

  return (
    <div style={wrapperStyle}>
      <APIProvider apiKey={GOOGLE_MAPS_API_KEY}>
        <Map
          style={{ width: '100%', height: '100%' }}
          defaultCenter={position}
          defaultZoom={15}
          gestureHandling="cooperative"
          zoomControl
          mapTypeControl={false}
          streetViewControl={false}
          fullscreenControl
          // Disable click — this is a read-only display.
          disableDoubleClickZoom={false}
        >
          <Marker position={position} title={businessName} />
        </Map>
      </APIProvider>
    </div>
  );
}
