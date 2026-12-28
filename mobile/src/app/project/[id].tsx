import { router, Stack, useLocalSearchParams, useNavigation, usePreventRemove } from 'expo-router';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Linking, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView as UntypedWebView, type WebViewMessageEvent } from 'react-native-webview';

import editorInfo from '@/assets/editor/editor-version.json';
import { ActionSheet } from '@/components/action-sheet';
import { PrimaryButton } from '@/components/buttons';
import { EmptyState } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Colors, Spacing } from '@/constants/theme';
import { answerEditorRequest, type PhoneRequest } from '@/editor/api-router';
import { startEditorServer } from '@/editor/editor-server';
import { createExportReceiver, saveToGallery, shareFile, sizeLabel, type ExportedFile, type ExportMessage } from '@/editor/export-receiver';
import { phoneViewScript } from '@/editor/phone-view';
import { listProjects } from '@/lib/project-store';

type EditorMessage = PhoneRequest | ExportMessage | { type: 'navigate'; to: 'home' } | { type: 'navigate'; to: 'project'; id: string };

/** keep-awake tag while an export runs */
const EXPORT_AWAKE = 'cb-export';

// react-native-webview 14 types WebView<P = undefined>, and WebViewProps & undefined is never: give P a real type.
const WebView = UntypedWebView<object>;
type WebViewHandle = InstanceType<typeof WebView>;

/** The editor saves 1 s after the last change (frontend/components/EditorShell.tsx); wait a little longer before closing. */
const AUTOSAVE_WAIT_MS = 1300;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A project, open in the editor: the desktop app's editor in a WebView, served by the app's own local server. */
export default function ProjectEditorScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const navigation = useNavigation();
  const webview = useRef<WebViewHandle>(null);
  const [origin, setOrigin] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [closing, setClosing] = useState(false);
  const [readyToLeave, setReadyToLeave] = useState(false);
  const leaveAction = useRef<Parameters<typeof navigation.dispatch>[0] | null>(null);
  const pendingRequests = useRef(0);

  // Set-up for the editor's page: the phone layout's viewport, the .fla file picker, the open projects (src/editor/phone-view.ts).
  const [startScript, setStartScript] = useState('');

  // Sideways, the editor has the whole height: the phone's status bar (time, battery) is hidden.
  const { width, height } = useWindowDimensions();

  // Exports (src/editor/export-receiver.ts): the screen stays on while one runs; a finished one offers Gallery and Share.
  const [exported, setExported] = useState<ExportedFile | null>(null);
  const exporting = useRef(false);
  const leftWhileExporting = useRef(false);
  const receiveExport = useMemo(
    () => createExportReceiver({
      onReady: setExported,
      onFail: (reason) => Alert.alert('Export could not be saved', reason),
    }),
    [],
  );
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active' && exporting.current) leftWhileExporting.current = true;
      if (state === 'active' && leftWhileExporting.current) {
        leftWhileExporting.current = false;
        if (exporting.current) Alert.alert('Export', 'Keep CharacterBazaar Studio open while a video is being made: in the background the phone may pause it.');
      }
    });
    return () => {
      subscription.remove();
      deactivateKeepAwake(EXPORT_AWAKE).catch(() => undefined);
    };
  }, []);
  const runSafely = useCallback(async (work: () => Promise<void>) => {
    try {
      await work();
    } catch (error) {
      Alert.alert('Something went wrong', error instanceof Error ? error.message : String(error));
    }
  }, []);

  useEffect(() => {
    let alive = true;
    Promise.all([startEditorServer(), listProjects().catch(() => null)]).then(
      ([value, projects]) => {
        if (!alive) return;
        setStartScript(phoneViewScript(projects));
        setOrigin(value);
      },
      (reason) => alive && setError(reason instanceof Error ? reason.message : String(reason)),
    );
    return () => {
      alive = false;
    };
  }, [attempt]);

  const retry = () => {
    setError(null);
    setAttempt((value) => value + 1);
  };

  // Leaving (Back, or Home inside the editor): give the editor's last autosave time to arrive first.
  usePreventRemove(Boolean(origin) && !readyToLeave, ({ data }) => {
    if (leaveAction.current) return;
    leaveAction.current = data.action;
    setClosing(true);
    (async () => {
      await sleep(AUTOSAVE_WAIT_MS);
      while (pendingRequests.current > 0) await sleep(100);
      setReadyToLeave(true);
    })();
  });

  useEffect(() => {
    if (readyToLeave && leaveAction.current) navigation.dispatch(leaveAction.current);
  }, [readyToLeave, navigation]);

  const onMessage = useCallback(async (event: WebViewMessageEvent) => {
    let message: EditorMessage;
    try {
      message = JSON.parse(event.nativeEvent.data);
    } catch {
      return;
    }
    if (message.type === 'api') {
      pendingRequests.current += 1;
      try {
        const reply = await answerEditorRequest(message, setExported);
        webview.current?.injectJavaScript(`window.__cbPhoneReply && window.__cbPhoneReply(${JSON.stringify(reply)}); true;`);
      } finally {
        pendingRequests.current -= 1;
      }
      return;
    }
    if (message.type === 'export') {
      if (message.step === 'busy') {
        exporting.current = message.on;
        if (message.on) activateKeepAwakeAsync(EXPORT_AWAKE).catch(() => undefined);
        else deactivateKeepAwake(EXPORT_AWAKE).catch(() => undefined);
      } else {
        receiveExport(message);
      }
      return;
    }
    if (message.type === 'navigate' && message.to === 'home') {
      if (router.canGoBack()) router.back();
      else router.replace('/');
    }
    // "project": the editor opens the other project in the same page by itself.
  }, [receiveExport]);

  if (error) {
    return (
      <SafeAreaView style={styles.center}>
        <Stack.Screen options={{ headerShown: true, title: 'Editor' }} />
        <EmptyState title="The editor could not start" hint={error}>
          <PrimaryButton label="Try again" onPress={retry} style={styles.retry} />
        </EmptyState>
      </SafeAreaView>
    );
  }

  if (!origin) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={Colors.accent} size="large" />
        <ThemedText type="small" themeColor="textSecondary">
          Preparing the editor…
        </ThemedText>
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.editor} edges={['top', 'bottom', 'left', 'right']}>
      <StatusBar style="light" hidden={width > height} />
      <WebView
        ref={webview}
        injectedJavaScriptBeforeContentLoaded={startScript}
        // The editor's version in the address: after an update the WebView cannot show its old copy of the page.
        source={{ uri: `${origin}/m/editor/?id=${encodeURIComponent(id)}&v=${editorInfo.version}` }}
        onMessage={onMessage}
        originWhitelist={[origin]}
        // Links that leave the editor (help pages, the website) open in the phone's browser.
        onShouldStartLoadWithRequest={(request) => {
          if (request.url.startsWith(origin) || request.url.startsWith('about:') || request.url.startsWith('blob:') || request.url.startsWith('data:')) {
            return true;
          }
          Linking.openURL(request.url).catch(() => undefined);
          return false;
        }}
        javaScriptEnabled
        domStorageEnabled
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        setSupportMultipleWindows={false}
        overScrollMode="never"
        bounces={false}
        webviewDebuggingEnabled={__DEV__}
        style={styles.webview}
        renderLoading={() => <ActivityIndicator style={StyleSheet.absoluteFill} color={Colors.accent} />}
        startInLoadingState
      />
      <ActionSheet
        visible={exported !== null}
        title={exported ? `${exported.name} · ${sizeLabel(exported.size)}` : undefined}
        actions={exported ? [
          // A project file (.cb) is not a picture or a video: it goes to Drive, WhatsApp, Files…
          ...(/\.cb$/i.test(exported.name) ? [] : [{
            label: 'Save to Gallery',
            onPress: () => runSafely(async () => {
              await saveToGallery(exported);
              Alert.alert('Saved to Gallery', `${exported.name} is in the CharacterBazaar Studio album.`, [
                { text: 'Share…', onPress: () => runSafely(() => shareFile(exported)) },
                { text: 'Done' },
              ]);
            }),
          }]),
          { label: 'Share…', onPress: () => runSafely(() => shareFile(exported)) },
        ] : []}
        onClose={() => setExported(null)}
      />
      {closing && (
        <View style={styles.saving} pointerEvents="none">
          <ActivityIndicator color={Colors.text} />
          <ThemedText type="small">Saving…</ThemedText>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.three,
    padding: Spacing.four,
    backgroundColor: Colors.background,
  },
  retry: {
    marginTop: Spacing.two,
  },
  editor: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  webview: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  saving: {
    position: 'absolute',
    alignSelf: 'center',
    top: '45%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.four,
    borderRadius: Spacing.five,
    backgroundColor: 'rgba(0,0,0,0.75)',
  },
});
