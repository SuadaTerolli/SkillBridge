import { Ionicons } from '@expo/vector-icons';
import { Platform, StyleSheet, Text, View } from 'react-native';

const isWeb = Platform.OS === 'web';

export default function NoAccessPage() {
  return (
    <View style={styles.container}>
      <View style={styles.card}>
        <View style={styles.iconBox}>
          <Ionicons name="lock-closed-outline" size={44} color="#FF0A6C" />
        </View>

        <Text style={styles.title}>Access Restricted</Text>

        <Text style={styles.message}>
          You don't have permission to view this page.
        </Text>

        <Text style={styles.subMessage}>
          Contact the super admin to request access.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8F8FC',
    alignItems: 'center',
    justifyContent: 'center',
    padding: isWeb ? 32 : 18,
  },
  card: {
    width: isWeb ? 430 : '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 26,
    padding: 30,
    borderWidth: 1,
    borderColor: '#ECECF2',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 5 },
    elevation: 3,
  },
  iconBox: {
    width: 86,
    height: 86,
    borderRadius: 28,
    backgroundColor: '#FFF0F6',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  title: {
    fontSize: isWeb ? 26 : 24,
    fontWeight: '900',
    color: '#100525',
    marginBottom: 10,
    textAlign: 'center',
  },
  message: {
    fontSize: 15,
    fontWeight: '800',
    color: '#7A7A8C',
    textAlign: 'center',
    marginBottom: 6,
  },
  subMessage: {
    fontSize: 14,
    fontWeight: '700',
    color: '#9CA3AF',
    textAlign: 'center',
  },
});