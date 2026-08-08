import { Ionicons } from '@expo/vector-icons';
import { Link } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

const PINK = '#FF0A6C';
const PINK_LIGHT = '#FFF0F6';
const PINK_BORDER = '#FFD8E7';

/**
 * Default Expo Router modal route — kept on-brand so it doesn't look like
 * a half-finished template if it ever gets accidentally opened. We never
 * link to it from the product UI, but it's still a valid /modal route the
 * router uses for stack presentations.
 */
export default function ModalScreen() {
  return (
    <View style={styles.container}>
      <View style={styles.iconBox}>
        <Ionicons name="information-circle-outline" size={32} color={PINK} />
      </View>
      <Text style={styles.title}>You opened the modal route.</Text>
      <Text style={styles.subtitle}>
        Nothing to see here — this is a built-in scaffold. Head back home to
        keep going.
      </Text>
      <Link href="/" dismissTo style={styles.link}>
        <Text style={styles.linkText}>Go to home screen</Text>
      </Link>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: '#FFF7FB',
  },
  iconBox: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: PINK_LIGHT,
    borderWidth: 1,
    borderColor: PINK_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  title: {
    fontSize: 18,
    fontWeight: '900',
    color: '#100525',
    textAlign: 'center',
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 13,
    color: '#6B7280',
    textAlign: 'center',
    fontWeight: '600',
    maxWidth: 320,
    marginBottom: 18,
    lineHeight: 19,
  },
  link: {
    paddingVertical: 12,
    paddingHorizontal: 22,
    borderRadius: 12,
    backgroundColor: PINK,
  },
  linkText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '900',
  },
});
