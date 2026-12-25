import type { ComponentProps } from 'react';
import { Platform, Text as NativeText, TextInput as NativeInput, type TextProps } from 'react-native';

/** Helvetica is part of iOS, so nothing has to be loaded. Android uses its own sans serif instead. The website brings its own font. */
export const font = Platform.OS === 'web' ? "'Host Grotesk', Helvetica, Arial, sans-serif" : 'Helvetica';

export function Text({ style, ...props }: TextProps) {
  return <NativeText {...props} style={[{ fontFamily: font }, style]} />;
}

export function TextInput({ style, ...props }: ComponentProps<typeof NativeInput>) {
  return <NativeInput {...props} style={[{ fontFamily: font }, style]} />;
}
