import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import { Colors } from '@/constants/theme';

/**
 * The project's picture shape inside a box: white (a new scene's background) in the project's 16:9 or 9:16 shape.
 * Shows the project's thumbnail once the editor makes one (Step 3).
 */
export function FramePreview({
  width,
  height,
  boxWidth,
  boxHeight,
  thumbnail,
}: {
  width: number;
  height: number;
  boxWidth: number;
  boxHeight: number;
  thumbnail?: string;
}) {
  const scale = Math.min(boxWidth / width, boxHeight / height);
  const frame = { width: Math.round(width * scale), height: Math.round(height * scale) };
  return (
    <View style={[styles.box, { width: boxWidth, height: boxHeight }]}>
      {thumbnail ? (
        // The editor rewrites the same file when the picture changes, so never show a cached copy.
        <Image source={{ uri: thumbnail }} style={frame} contentFit="cover" cachePolicy="none" />
      ) : (
        <View style={[styles.blank, frame]} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  blank: {
    backgroundColor: '#ffffff',
    borderRadius: 2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.border,
  },
});
