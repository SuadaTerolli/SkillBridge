import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import {
    Linking,
    Platform,
    Pressable,
    StyleSheet,
    Text,
    View,
} from 'react-native';
import AuthLayout from '../../components/AuthLayout';

const isWeb = Platform.OS === 'web';

const DARK = '#101828';
const GRAY = '#667085';
const RED = '#F04438';
const PINK = '#FF006E';

// Contact email shown when a student wants to dispute a rejection. Set the
// EXPO_PUBLIC_SUPERADMIN_EMAIL env var to your real superadmin inbox.
const SUPERADMIN_EMAIL =
  process.env.EXPO_PUBLIC_SUPERADMIN_EMAIL || 'skillbridge.projekt@gmail.com';

export default function AccountNotApprovedScreen() {
  return (
    // Default hero proportions — unified across every welcome-bg
    // mobile page.
    <AuthLayout>
      <Pressable style={styles.backButton} onPress={() => router.replace('/')}>
        <Ionicons name="chevron-back" size={24} color={DARK} />
      </Pressable>

      <View style={styles.content}>
        <View style={styles.iconCircle}>
          <Ionicons name="close" size={40} color={RED} />
        </View>

        <Text style={styles.title}>
          Account Not Approved
        </Text>

        <Text style={styles.description}>
          Unfortunately your account was not approved.
        </Text>

        <Text style={styles.subText}>
          If you believe this is a mistake, please resubmit{'\n'}
          with the correct information.
        </Text>

        <View style={styles.contactBox}>
          <Ionicons name="mail-outline" size={18} color={PINK} />
          <View style={{ flex: 1 }}>
            <Text style={styles.contactTitle}>Have concerns?</Text>
            <Text style={styles.contactText}>
              Write to our superadmin at{' '}
              <Text
                style={styles.contactLink}
                onPress={() =>
                  Linking.openURL(
                    `mailto:${SUPERADMIN_EMAIL}?subject=` +
                      encodeURIComponent('Account approval review'),
                  )
                }
              >
                {SUPERADMIN_EMAIL}
              </Text>
              .
            </Text>
          </View>
        </View>

        <Pressable
          style={({ pressed }) => [
            styles.button,
            pressed && { opacity: 0.85 },
          ]}
          onPress={() => {
            router.replace('/auth/sign-up');
          }}
        >
          <Text style={styles.buttonText}>Resubmit Application</Text>
        </Pressable>
      </View>
    </AuthLayout>
  );
}

const styles = StyleSheet.create({
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#ECEAF0',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
    alignSelf: 'flex-start',
  },

  content: {
    width: '100%',
    alignItems: 'center',
  },

  iconCircle: {
    width: 78,
    height: 78,
    borderRadius: 39,
    backgroundColor: '#FEE4E2',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 17,
  },

  title: {
    fontSize: 24,
    fontWeight: '700',
    color: DARK,
    textAlign: 'center',
    marginBottom: 8,
  },

  description: {
    fontSize: 14,
    color: GRAY,
    textAlign: 'center',
    marginBottom: 18,
  },

  subText: {
    fontSize: 13,
    color: GRAY,
    textAlign: 'center',
    marginBottom: 18,
    lineHeight: 20,
  },

  contactBox: {
    width: '100%',
    flexDirection: 'row',
    gap: 12,
    backgroundColor: '#FFF0F6',
    borderRadius: 14,
    padding: 14,
    marginBottom: 22,
    borderWidth: 1,
    borderColor: '#FFD1E3',
    alignItems: 'flex-start',
  },
  contactTitle: { fontSize: 13, fontWeight: '800', color: DARK, marginBottom: 3 },
  contactText: { fontSize: 12, color: GRAY, lineHeight: 18 },
  contactLink: { color: PINK, fontWeight: '800' },

  button: {
    width: '100%',
    height: 50,
    borderRadius: 14,
    backgroundColor: PINK,
    alignItems: 'center',
    justifyContent: 'center',
  },

  buttonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
});