import { Text as NativeText, TextInput as NativeInput, type TextInputProps, type TextProps } from 'react-native';

/** Part of iOS, so nothing has to be loaded. Android uses its own sans serif instead. */
export const font = 'Helvetica';

export function Text({ style, ...props }: TextProps) {
  return <NativeText {...props} style={[{ fontFamily: font }, style]} />;
}

export function TextInput({ style, ...props }: TextInputProps) {
  return <NativeInput {...props} style={[{ fontFamily: font }, style]} />;
}
