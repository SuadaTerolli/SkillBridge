// Type declaration for the platform-resolved BusinessLocationMap component.
// Metro picks up `BusinessLocationMap.web.tsx` on web and
// `BusinessLocationMap.native.tsx` on iOS/Android automatically. TypeScript
// needs this declaration file so `import BusinessLocationMap from
// '../../components/BusinessLocationMap'` type-checks on every platform.

import { ComponentType } from 'react';

export type BusinessLocationMapProps = {
  latitude: string;
  longitude: string;
  onLocationChange: (lat: string, lng: string) => void;
  /** Optional pixel height. Defaults to 240 — small enough to fit a
   *  phone, big enough that the search overlay + tap-hint still
   *  read clearly. */
  height?: number;
};

declare const BusinessLocationMap: ComponentType<BusinessLocationMapProps>;
export default BusinessLocationMap;
