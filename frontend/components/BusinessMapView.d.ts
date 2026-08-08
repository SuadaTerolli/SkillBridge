// Type declaration for the platform-resolved BusinessMapView component.
// Metro picks the `.web.tsx` / `.native.tsx` variant automatically; this
// file just keeps TypeScript happy on every platform.

import { ComponentType } from 'react';

export type BusinessMapViewProps = {
  /** Latitude as a string (mirrors the rest of the codebase). May be empty. */
  latitude: string | number | null | undefined;
  /** Longitude as a string. May be empty. */
  longitude: string | number | null | undefined;
  /** Tooltip / aria-label shown on the marker. */
  businessName?: string;
  /** Pixel height of the map's bounded container. Defaults to 200 — the
   *  size every caller visually wants. Pinning the height in pixels
   *  keeps the map in its own slot and stops it from stretching the
   *  surrounding card row to its own intrinsic height. */
  height?: number;
  /** When true the map fills its parent via absolute positioning,
   *  which lets it stretch alongside a tall sibling (e.g. the chip
   *  grid in business-detail pages). The parent MUST give us a
   *  bounded height, otherwise the map will collapse to 0. Defaults
   *  to false — most callers want the fixed-height behavior. */
  fillParent?: boolean;
};

declare const BusinessMapView: ComponentType<BusinessMapViewProps>;
export default BusinessMapView;
