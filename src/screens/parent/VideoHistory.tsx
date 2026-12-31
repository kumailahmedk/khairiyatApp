// The parent looks back at a child's past video messages. Clips are kept for a month on the server. The list
// shows a thumbnail, the date and time, and the size, without downloading anything; a clip is downloaded only
// when it is tapped, and played in the same full-screen player the live alert uses.
import * as Sharing from 'expo-sharing';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, View } from 'react-native';
import { translate, useUrdu } from '../../i18n';
import { rpc } from '../../supabase';
import { AppText, colors, Icon, PageHeader } from '../../ui';
import { fileSize, getVideoFile } from '../../videoClip';

type Clip = { sos_id: string; at: string; thumb: string | null; bytes: number };

const dateOf = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

export function VideoHistory({
  childId,
  childName,
  onClose,
}: {
  childId: string;
  childName: string;
  onClose: () => void;
}) {
  const isUrdu = useUrdu();
  const [clips, setClips] = useState<Clip[] | null>(null);
  const [videoFile, setVideoFile] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const player = useVideoPlayer(null, (created) => {
    created.loop = false;
  });

  useEffect(() => {
    rpc<Clip[]>('child_videos', { p_child: childId })
      .then(setClips)
      .catch(() => setClips([]));
  }, [childId]);

  useEffect(() => {
    if (!videoFile) return;
    let active = true;
    player
      .replaceAsync(videoFile)
      .then(() => {
        if (active) player.play();
      })
      .catch((error) => console.warn('play video', error));
    return () => {
      active = false;
    };
  }, [videoFile]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = async (clip: Clip) => {
    setOpening(clip.sos_id);
    const file = await getVideoFile(clip.sos_id).catch(() => null);
    setOpening(null);
    if (file) setVideoFile(file);
  };

  return (
    <Modal animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: colors.white }}>
        <PageHeader
          title={translate(`${childName}'s videos`, `${childName} کی ویڈیوز`, `${childName} ki videos`)}
          back={onClose}
        />
        <ScrollView contentContainerStyle={{ padding: 20, gap: 12 }}>
          {clips === null ? (
            <ActivityIndicator color={colors.brand} style={{ marginTop: 32 }} />
          ) : clips.length === 0 ? (
            <View style={{ alignItems: 'center', marginTop: 48, gap: 12 }}>
              <Icon name="video" color={colors.mute} size={40} />
              <AppText mute center>
                {translate('No videos yet.', 'ابھی کوئی ویڈیو نہیں۔', 'Abhi koi video nahi.')}
              </AppText>
            </View>
          ) : (
            clips.map((clip) => (
              <Pressable
                key={clip.sos_id}
                onPress={() => open(clip)}
                style={{
                  flexDirection: isUrdu ? 'row-reverse' : 'row',
                  alignItems: 'center',
                  gap: 14,
                  backgroundColor: colors.soft,
                  borderRadius: 18,
                  padding: 10,
                }}
              >
                <View
                  style={{
                    width: 104,
                    height: 72,
                    borderRadius: 12,
                    overflow: 'hidden',
                    backgroundColor: colors.black,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {clip.thumb ? (
                    <Image
                      source={{ uri: 'data:image/jpeg;base64,' + clip.thumb }}
                      style={{ width: '100%', height: '100%' }}
                      resizeMode="cover"
                    />
                  ) : (
                    <Icon name="video" color={colors.white} />
                  )}
                  <View
                    style={{
                      position: 'absolute',
                      width: 34,
                      height: 34,
                      borderRadius: 17,
                      backgroundColor: 'rgba(0,0,0,0.45)',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {opening === clip.sos_id ? (
                      <ActivityIndicator color={colors.white} />
                    ) : (
                      <Icon name="play" color={colors.white} size={18} />
                    )}
                  </View>
                </View>
                <View style={{ flex: 1, gap: 3 }}>
                  <AppText bold>{dateOf(clip.at)}</AppText>
                  <AppText size="small" mute>
                    {timeOf(clip.at)}
                    {fileSize(clip.bytes) ? ' · ' + fileSize(clip.bytes) : ''}
                  </AppText>
                </View>
              </Pressable>
            ))
          )}
        </ScrollView>

        <Modal visible={!!videoFile} animationType="fade" onRequestClose={() => setVideoFile(null)}>
          <View style={{ flex: 1, backgroundColor: colors.black }}>
            <VideoView style={{ flex: 1 }} player={player} contentFit="contain" nativeControls />
            <View style={{ flexDirection: 'row', backgroundColor: colors.black }}>
              <Pressable
                onPress={async () => {
                  if (videoFile && (await Sharing.isAvailableAsync())) await Sharing.shareAsync(videoFile);
                }}
                style={{ flex: 1, padding: 18, alignItems: 'center' }}
              >
                <AppText size="big" color={colors.white}>
                  {translate('Save to phone', 'فون میں محفوظ کریں', 'Phone mein save karein')}
                </AppText>
              </Pressable>
              <Pressable
                onPress={() => {
                  player.pause();
                  setVideoFile(null);
                }}
                style={{ flex: 1, padding: 18, alignItems: 'center' }}
              >
                <AppText size="big" color={colors.white}>
                  {translate('Close', 'بند کریں', 'Band karein')}
                </AppText>
              </Pressable>
            </View>
          </View>
        </Modal>
      </View>
    </Modal>
  );
}
