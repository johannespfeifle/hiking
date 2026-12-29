import type { ComponentProps } from 'react';
import { Platform, Text as NativeText, TextInput as NativeInput, type TextProps } from 'react-native';

const WEB = Platform.OS === 'web';
/** Both fonts are part of iOS, macOS and Windows, so nothing has to be loaded. Android uses its own ones instead. */
const HELVETICA = WEB ? 'Helvetica, Arial, sans-serif' : 'Helvetica';
/** For titles and the words of the menu. It has no thinner kind. */
export const GEORGIA = WEB ? 'Georgia, serif' : 'Georgia';
/** A bit thinner than normal, where the device has such a Helvetica, like everything of Apple. */
export const LIGHT = '300';
const base = { fontFamily: HELVETICA, fontWeight: LIGHT } as const;

export function Text({ style, ...props }: TextProps) {
  return <NativeText {...props} style={[base, style]} />;
}

export function TextInput({ style, ...props }: ComponentProps<typeof NativeInput>) {
  return <NativeInput {...props} style={[base, style]} />;
}
