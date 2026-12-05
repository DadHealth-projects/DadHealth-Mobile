import React, { createContext, forwardRef, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Keyboard, ScrollView, StyleSheet, TextInput, View, type KeyboardAvoidingViewProps, type ScrollViewProps } from 'react-native';

import { cssInterop } from 'nativewind';

const KeyboardBoundary = createContext(false);

/** Only avoid the overlap left AFTER native window resizing (including Android modals). */
export function keyboardOverlap(bottom: number, keyboardTop: number | undefined) {
  return keyboardTop === undefined ? 0 : Math.max(0, bottom - keyboardTop);
}

export function FormKeyboardAvoidingView({ children, style, onLayout, behavior: _behavior,
  keyboardVerticalOffset: _offset, contentContainerStyle: _contentStyle, enabled = true,
  ...props }: KeyboardAvoidingViewProps) {
  const frame = useRef<React.ComponentRef<typeof View>>(null);
  const keyboardTop = useRef<number | undefined>(undefined);
  const sequence = useRef(0);
  const [overlap, setOverlap] = useState(0);
  const measure = useCallback(() => {
    const request = ++sequence.current;
    frame.current?.measureInWindow((_x, y, _width, height) => {
      if (request === sequence.current) setOverlap(keyboardOverlap(y + height, keyboardTop.current));
    });
  }, []);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', event => {
      keyboardTop.current = event.endCoordinates.screenY;
      measure();
    });
    const change = Keyboard.addListener('keyboardWillChangeFrame', event => {
      keyboardTop.current = event.endCoordinates.screenY;
      measure();
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => {
      keyboardTop.current = undefined;
      sequence.current++;
      setOverlap(0);
    });
    keyboardTop.current = Keyboard.metrics()?.screenY;
    measure();
    return () => { sequence.current++; show.remove(); change.remove(); hide.remove(); };
  }, [measure]);
  return <View {...props} ref={frame} collapsable={false} style={style}
    onLayout={event => { measure(); onLayout?.(event); }}>
    <KeyboardBoundary.Provider value={true}>
      <View style={{ flex: 1, minHeight: 0, marginBottom: enabled ? overlap : 0, justifyContent: StyleSheet.flatten(style)?.justifyContent, alignItems: StyleSheet.flatten(style)?.alignItems }}>
        {children}
      </View>
    </KeyboardBoundary.Provider>
  </View>;
}

cssInterop(FormKeyboardAvoidingView, { className: 'style' });

/** Keep native ScrollView refs/props; one avoidance boundary per vertical form. */
export const FormScrollView = forwardRef<React.ComponentRef<typeof ScrollView>, ScrollViewProps>(function FormScrollView(props, forwardedRef) {
  const inside = useContext(KeyboardBoundary);
  const scroll = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const reveal = useCallback(() => {
    if (props.horizontal || !Keyboard.isVisible()) return;
    const input = TextInput.State.currentlyFocusedInput();
    const content = scroll.current?.getInnerViewRef();
    // Hidden/mounted sibling screens must not scroll an input owned by another form.
    if (input && content?.contains(input)) {
      scroll.current?.scrollResponderScrollNativeHandleToKeyboard(input, 16, true);
    }
  }, [props.horizontal]);
  useEffect(() => {
    const subscription = Keyboard.addListener('keyboardDidShow', reveal);
    return () => subscription.remove();
  }, [reveal]);
  const content = <ScrollView keyboardShouldPersistTaps="handled" {...props}
    keyboardDismissMode="none"
    automaticallyAdjustKeyboardInsets={false}
    ref={node => {
      scroll.current = node;
      if (typeof forwardedRef === 'function') forwardedRef(node);
      else if (forwardedRef) forwardedRef.current = node;
    }}
    onLayout={event => { reveal(); props.onLayout?.(event); }}
    onFocus={event => { requestAnimationFrame(reveal); props.onFocus?.(event); }}
  />;
  if (inside || props.horizontal) return content;
  return <FormKeyboardAvoidingView style={{ flex: 1, minHeight: 0 }}>{content}</FormKeyboardAvoidingView>;
});
