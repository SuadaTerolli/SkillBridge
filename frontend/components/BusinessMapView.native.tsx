/**
 * BusinessMapView — native variant. Shows a read-only map with a single
 * marker on the business's saved location. Renders nothing if either
 * coordinate is missing so the caller can collapse the surrounding card.
 *
 * The container takes an explicit pixel height — using `height: '100%'`
 * inside a parent that only had `minHeight` (which is what every caller
 * does) caused react-native-maps to grow to fill the parent ScrollView's
 * full content height, pushing every section below the map off-screen
 * (that was the "mobile business profile doesn't open past the map"
 * bug). A bounded pixel height is what react-native-maps needs to lay
 * itself out predictably. Callers can override via the `height` prop.
 */
import { StyleSheet, View } from 'react-native';
import MapView, { Marker, PROVIDER_GOOGLE } from 'react-native-maps';

type Props = {
  latitude: string | number | null | undefined;
  longitude: string | number | null | undefined;
  businessName?: string;
  /** Optional pixel height for the bounded-box mode. Defaults to 200
   *  (a sane mobile size that won't fight the surrounding ScrollView). */
  height?: number;
  /**
   * When true, fill the entire parent box (parent MUST give us a
   * bounded height — `flex:1` inside a stretch-aligned row works).
   * Used on web business-detail pages where the map should stretch
   * alongside a tall chip column. We never use this on native because
   * a parent ScrollView can pass us an unbounded height and the map
   * would consume the whole page (the original bug).
   */
  fillParent?: boolean;
};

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

  const containerStyle = fillParent
    ? [styles.container, StyleSheet.absoluteFillObject]
    : [styles.container, { height }];

  return (
    <View style={containerStyle}>
      <MapView
        provider={PROVIDER_GOOGLE}
        style={StyleSheet.absoluteFillObject}
        initialRegion={{
          latitude: lat,
          longitude: lng,
          latitudeDelta: 0.01,
          longitudeDelta: 0.01,
        }}
        // Read-only: still allow gestures so the user can pan / zoom to see
        // the surrounding area, but no edit affordances.
        scrollEnabled
        zoomEnabled
        rotateEnabled={false}
        pitchEnabled={false}
      >
        <Marker
          coordinate={{ latitude: lat, longitude: lng }}
          title={businessName}
        />
      </MapView>
    </View>
  );
}

const styles = StyleSheet.create({
  // width: '100%' fills whatever column the caller put us in.
  // height comes from the prop so the map is always a bounded box,
  // never an unbounded "100%" that drives RN into a corner inside a
  // ScrollView.
  container: { width: '100%', overflow: 'hidden' },
});
