/**
 * FilePicker — file upload widget used inside the registration forms.
 *
 * Web:    renders a hidden <input type="file">, triggers a click on it
 *         when the visible card is pressed. Reads the chosen file as base64
 *         and hands it back to the parent via onSelected so the registration
 *         flow can persist it in AsyncStorage and upload it after email
 *         confirmation.
 *
 * Native: opens the system image picker (for `accept="image/*"`) or
 *         document picker (for everything else) via expo-image-picker
 *         and expo-document-picker. The chosen file is read as base64
 *         and handed back through the same onSelected callback the web
 *         path uses, so the rest of the registration flow doesn't have
 *         to care which platform produced the file.
 */

import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
// expo-file-system v18 split the synchronous `readAsStringAsync` and
// `EncodingType` API out into the `/legacy` subpath. We only need the
// base64 read here, so legacy is exactly the right level of API surface.
import * as FileSystem from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import { useRef, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { prepareWebFile, type PendingFile } from '../lib/uploads';

const PINK = '#FF0062';
const FONT = 'NexaXBold';
const isWeb = Platform.OS === 'web';

export type FilePickerProps = {
  label: string;
  required?: boolean;
  bucket: PendingFile['bucket'];
  field: PendingFile['field'];
  /** Restrict picker to certain types ("image/*" / "application/pdf"). */
  accept?: string;
  /** Visible icon. */
  icon: keyof typeof Ionicons.glyphMap;
  /** Big variant for the student-card box. */
  large?: boolean;
  /**
   * Called whenever the user picks a file. The parent should append the
   * returned PendingFile into `pendingFiles` so it gets uploaded after
   * email confirmation.
   */
  onSelected?: (file: PendingFile) => void;
};

export default function FilePicker({
  label,
  required,
  bucket,
  field,
  accept,
  icon,
  large,
  onSelected,
}: FilePickerProps) {
  const [chosenName, setChosenName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const handlePress = () => {
    if (isWeb) {
      inputRef.current?.click();
    } else {
      handleNativePick();
    }
  };

  const handleWebChange = async (e: any) => {
    setError(null);
    const file: File | undefined = e.target.files?.[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setError('File is too large (max 8 MB).');
      return;
    }
    try {
      const pending = await prepareWebFile(file, bucket, field);
      setChosenName(file.name);
      onSelected?.(pending);
    } catch (err: any) {
      setError(err?.message ?? 'Could not read file.');
    }
  };

  /**
   * Native picker. For an image-only field (`accept="image/*"`) we open
   * the photo library via expo-image-picker — that gives the user the
   * recents grid + crop controls they expect. For everything else (CV
   * PDFs, Word docs, etc.) we open expo-document-picker.
   *
   * Both paths converge on the same PendingFile shape the web flow
   * produces, so the rest of the signup form treats the file uniformly.
   */
  const handleNativePick = async () => {
    setError(null);
    try {
      const wantsImage = !!accept && accept.startsWith('image/');
      if (wantsImage) {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          setError('Permission to access photos is required.');
          return;
        }
        const result = await ImagePicker.launchImageLibraryAsync({
          // 'images' is the supported value in the new ImagePicker API.
          mediaTypes: ImagePicker.MediaTypeOptions?.Images ?? 'images',
          base64: true,
          quality: 0.85,
        });
        if (result.canceled || !result.assets || result.assets.length === 0) {
          return;
        }
        const asset = result.assets[0];
        const name = asset.fileName ?? `photo-${Date.now()}.jpg`;
        const mimeType = asset.mimeType ?? 'image/jpeg';
        const base64 = asset.base64 ?? (await readBase64(asset.uri));
        if (!base64) {
          setError('Could not read the selected photo.');
          return;
        }
        const pending: PendingFile = { bucket, field, name, mimeType, base64 };
        setChosenName(name);
        onSelected?.(pending);
        return;
      }

      // Non-image — PDF / Word / etc. Convert the comma-separated
      // `accept` string into an array of MIME types so expo-document-
      // picker treats it as a list of allowed types. Without this it
      // would be handed a single "type/a,type/b,type/c" string and
      // silently rejected by iOS as an unknown MIME, which is why
      // .docx / .doc CVs wouldn't appear in the picker on a phone
      // even though the web side accepted them.
      const typeList: string | string[] = accept
        ? accept.split(',').map((s) => s.trim()).filter(Boolean)
        : '*/*';
      const result = await DocumentPicker.getDocumentAsync({
        type: typeList,
        multiple: false,
        copyToCacheDirectory: true,
      });
      if (result.canceled || !result.assets || result.assets.length === 0) {
        return;
      }
      const asset = result.assets[0];
      const size = asset.size ?? 0;
      if (size > 8 * 1024 * 1024) {
        setError('File is too large (max 8 MB).');
        return;
      }
      const base64 = await readBase64(asset.uri);
      if (!base64) {
        setError('Could not read the selected file.');
        return;
      }
      const pending: PendingFile = {
        bucket,
        field,
        name: asset.name ?? `file-${Date.now()}`,
        mimeType: asset.mimeType ?? 'application/octet-stream',
        base64,
      };
      setChosenName(asset.name ?? 'Selected file');
      onSelected?.(pending);
    } catch (err: any) {
      if (Platform.OS !== 'web') {
        Alert.alert('Could not pick file', err?.message ?? 'Try again.');
      } else {
        setError(err?.message ?? 'Could not pick file.');
      }
    }
  };

  return (
    <View style={{ width: '100%' }}>
      <Text style={styles.label}>
        {label}
        {required ? <Text style={styles.star}> *</Text> : null}
      </Text>

      <Pressable
        style={({ pressed }) => [
          styles.box,
          large && styles.boxLarge,
          chosenName && styles.boxFilled,
          pressed && { opacity: 0.85 },
        ]}
        onPress={handlePress}
      >
        <View style={styles.iconBox}>
          <Ionicons
            name={chosenName ? 'checkmark' : icon}
            size={large ? 26 : 22}
            color={PINK}
          />
        </View>
        <Text style={styles.title}>
          {chosenName ?? (isWeb ? 'Click to choose a file' : 'Tap to choose a file')}
        </Text>
        {!chosenName && accept ? (
          <Text style={styles.subtitle}>{prettyAccept(accept)}</Text>
        ) : null}
        {error ? <Text style={styles.errorText}>{error}</Text> : null}
      </Pressable>

      {isWeb ? (
        // eslint-disable-next-line jsx-a11y/role-supports-aria-props
        <input
          ref={inputRef as any}
          type="file"
          accept={accept}
          style={{ display: 'none' }}
          onChange={handleWebChange}
        />
      ) : null}
    </View>
  );
}

/**
 * Read a native file URI as base64 using expo-file-system. Returns null on
 * any read failure (the caller treats this as "could not read the file").
 */
async function readBase64(uri: string): Promise<string | null> {
  try {
    return await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
  } catch {
    return null;
  }
}

function prettyAccept(accept: string) {
  if (accept === 'application/pdf') return 'PDF';
  if (accept === 'image/*') return 'PNG, JPG';
  // CV picker passes a comma-separated list — collapse it to a friendly label.
  if (accept.includes('pdf') && accept.includes('wordprocessingml')) return 'PDF or Word (.docx, .doc)';
  if (accept.includes('wordprocessingml')) return 'Word (.docx, .doc)';
  return accept;
}

const styles = StyleSheet.create({
  label: {
    marginBottom: 6,
    fontSize: 13,
    fontFamily: FONT,
    // Match the bold weight used by every other registration field
    // (PhoneField, CityField, CountryField, plain Field) so the form has
    // a consistent header style.
    fontWeight: '700',
    color: '#111827',
  },
  star: { color: PINK },
  box: {
    minHeight: 78,
    borderWidth: 1,
    borderColor: '#E1E4EA',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    paddingHorizontal: 14,
    backgroundColor: '#FFFFFF',
  },
  boxLarge: { minHeight: 140 },
  boxFilled: { borderColor: PINK, backgroundColor: '#FFF5F8' },
  iconBox: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FFF0F6',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  title: {
    fontSize: 13,
    fontFamily: FONT,
    color: '#111827',
    textAlign: 'center',
  },
  subtitle: {
    marginTop: 4,
    fontSize: 11,
    fontFamily: FONT,
    color: '#8A8A9E',
    textAlign: 'center',
  },
  errorText: {
    marginTop: 6,
    color: '#DC2626',
    fontSize: 11,
    fontFamily: FONT,
  },
});
