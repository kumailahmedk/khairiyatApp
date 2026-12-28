import { randomUUID } from 'expo-crypto';
import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  BackHandler,
  FlatList,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from 'react-native';
import { sync } from '../background';
import { translate, useUrdu } from '../i18n';
import { conversationOf } from '../policy';
import { rpc } from '../supabase';
import type { Message, Profile } from '../types';
import { Button, colors, PageHeader, Icon, AppText, time, TONES } from '../ui';
import type { Family } from '../useFamily';

type Local = Message & { state?: 'sending' | 'failed' };
const shortTime = (at: string) =>
  new Date(at).toDateString() === new Date().toDateString()
    ? time(at)
    : new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const messageText = (message: Message) =>
  message.kind === 'ask' && message.body === 'back'
    ? translate('When will you be back?', 'کب واپس آؤ گے؟', 'Kab wapas aaoge?')
    : message.kind === 'ask'
      ? translate('Where are you?', 'بیٹا، کہاں ہو؟', 'Beta, kahan ho?')
      : message.body;

/** Two people have one conversation. A bigger family first sees a list: everyone together, then each person. */
export function Chat({
  me,
  data,
  reload,
  start,
  news,
  read,
  call,
}: {
  call: (person: Profile) => void;
  start?: string;
  news: Message[];
  read: (message: Message) => void;
  me: Profile;
  data: Family;
  reload: () => Promise<void>;
}) {
  const [recipientId, setRecipientId] = useState<string | null>(start && start !== 'all' ? start : null); // null = the whole family
  const [isConversationOpen, setConversationOpen] = useState(!!start);
  const onlyTwoPeople = data.people.length <= 2; // no tabs then, so everything is in one list
  const isListOpen = !onlyTwoPeople && !isConversationOpen;
  useEffect(() => {
    if (onlyTwoPeople || !isConversationOpen) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setConversationOpen(false);
      return true;
    });
    return () => subscription.remove();
  }, [onlyTwoPeople, isConversationOpen]);
  const isUrdu = useUrdu();
  const [text, setText] = useState('');
  const [myPending, setMyPending] = useState<Local[]>([]);
  const list = useMemo(() => {
    const known = new Set(data.messages.map((message) => message.id));
    const allMessages: Local[] = [...myPending.filter((message) => !known.has(message.id)), ...data.messages];
    return allMessages
      .filter((message) =>
        onlyTwoPeople
          ? true
          : recipientId
            ? (message.from_id === me.id && message.to_id === recipientId) ||
              (message.from_id === recipientId && message.to_id === me.id)
            : !message.to_id,
      )
      .sort((first, second) => second.at.localeCompare(first.at));
  }, [data.messages, myPending, recipientId, onlyTwoPeople, me.id]);
  // What is on screen counts as read.
  useEffect(() => {
    if (!isListOpen)
      for (const message of news)
        if (onlyTwoPeople || conversationOf(message, me.id) === (recipientId ?? 'all')) read(message);
  }, [news, recipientId, onlyTwoPeople, isListOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  const unreadCount = (id: string | null) =>
    news.filter((message) => conversationOf(message, me.id) === (id ?? 'all')).length;
  const lastOf = (id: string | null) =>
    data.messages
      .filter((message) => conversationOf(message, me.id) === (id ?? 'all'))
      .sort((first, second) => Date.parse(second.at) - Date.parse(first.at))[0];
  const name = (id: string) => data.people.find((person) => person.id === id)?.name ?? '';

  const other = onlyTwoPeople
    ? data.people.find((person) => person.id !== me.id)
    : data.people.find((person) => person.id === recipientId);

  // The id stays the same on a retry, so the server never stores a message twice.
  const sendMessage = async (message: Local) => {
    setMyPending((previous) => [
      ...previous.filter((item) => item.id !== message.id),
      { ...message, state: 'sending' },
    ]);
    try {
      await rpc('send_message', { p_id: message.id, p_to: message.to_id, p_body: message.body });
      setMyPending((previous) =>
        previous.map((item) => (item.id === message.id ? { ...item, state: undefined } : item)),
      );
      await reload();
      if (me.role === 'child') sync().catch((error) => console.warn('sync', error));
    } catch (error) {
      console.warn('chat', error);
      setMyPending((previous) =>
        previous.map((item) => (item.id === message.id ? { ...item, state: 'failed' } : item)),
      );
    }
  };
  const confirmDelete = (message: Local) =>
    Alert.alert(
      translate('Delete this message?', 'یہ پیغام مٹائیں؟', 'Yeh paigham mitayein?'),
      translate(
        'It is deleted for everyone.',
        'یہ سب کے فون سے مٹ جائے گا۔',
        'Yeh sab ke phone se mit jayega.',
      ),
      [
        { text: translate('No', 'نہیں', 'Nahi'), style: 'cancel' },
        {
          text: translate('Delete', 'مٹائیں', 'Mitayein'),
          style: 'destructive',
          onPress: () => {
            rpc('delete_message', { p_id: message.id })
              .then(() => {
                setMyPending((previous) => previous.filter((item) => item.id !== message.id));
                return reload();
              })
              .catch((error) => Alert.alert(String(error.message ?? error)));
          },
        },
      ],
    );
  const confirmClearGroup = () =>
    Alert.alert(
      translate('Delete the whole group chat?', 'گروپ کی ساری چیٹ مٹائیں؟', 'Group ki sari chat mitayein?'),
      translate(
        'Everything written to the group is deleted for everyone and cannot be brought back. Private chats stay.',
        'گروپ میں لکھا سب کچھ سب کے لیے مٹ جائے گا اور واپس نہیں آئے گا۔ الگ الگ چیٹ رہے گی۔',
        'Group mein likha sab kuch sab ke liye mit jayega aur wapas nahi aayega. Alag alag chat rahegi.',
      ),
      [
        { text: translate('No', 'نہیں', 'Nahi'), style: 'cancel' },
        {
          text: translate('Delete', 'مٹائیں', 'Mitayein'),
          style: 'destructive',
          onPress: () => {
            rpc('clear_group')
              .then(() => {
                setMyPending((previous) => previous.filter((message) => message.to_id));
                return reload();
              })
              .catch((error) => Alert.alert(String(error.message ?? error)));
          },
        },
      ],
    );
  const submitText = () => {
    const body = text.trim();
    if (!body) return;
    setText('');
    sendMessage({
      id: randomUUID(),
      from_id: me.id,
      to_id: onlyTwoPeople ? (other?.id ?? null) : recipientId,
      kind: 'text',
      body,
      at: new Date().toISOString(),
    });
  };
  if (isListOpen) {
    // The private ones first, newest on top. The group comes last, so nobody writes to everyone by mistake.
    const describe = (conversation: { id: string | null; name: string }) => ({
      id: conversation.id,
      name: conversation.name,
      last: lastOf(conversation.id),
      fresh: unreadCount(conversation.id),
    });
    const conversations = [
      ...data.people
        .filter((person) => person.id !== me.id)
        .map(describe)
        .sort(
          (first, second) =>
            Date.parse(second.last?.at ?? '1970-01-01') - Date.parse(first.last?.at ?? '1970-01-01'),
        ),
      // Children see the group only once a grown-up has written in it.
      ...(me.role !== 'child' || lastOf(null)
        ? [
            describe({
              id: null,
              name: translate('Group: everyone', 'گروپ: سب گھر والے', 'Group: sab ghar wale'),
            }),
          ]
        : []),
    ];
    return (
      <ScrollView>
        <PageHeader title={translate('Chat', 'بات چیت', 'Baat cheet')} />
        {conversations.map((conversation) => (
          <Pressable
            key={conversation.id ?? 'all'}
            accessibilityRole="button"
            onPress={() => {
              setRecipientId(conversation.id);
              setConversationOpen(true);
            }}
            style={({ pressed }) => ({
              flexDirection: isUrdu ? 'row-reverse' : 'row',
              alignItems: 'center',
              gap: 14,
              paddingHorizontal: 22,
              paddingVertical: 14,
              backgroundColor: pressed ? colors.soft : colors.white,
            })}
          >
            <View
              style={{
                width: 52,
                height: 52,
                borderRadius: 26,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: conversation.id ? TONES.way.background : TONES.safe.background,
              }}
            >
              {conversation.id ? (
                <AppText size="big" color={TONES.way.foreground}>
                  {conversation.name.trim().slice(0, 1).toUpperCase()}
                </AppText>
              ) : (
                <Icon name="people" color={TONES.safe.foreground} />
              )}
            </View>
            <View style={{ flex: 1 }}>
              <AppText bold>{conversation.name}</AppText>
              <AppText
                size="small"
                mute={!conversation.fresh}
                bold={conversation.fresh > 0}
                numberOfLines={1}
              >
                {!conversation.last
                  ? translate('No messages yet', 'ابھی کوئی پیغام نہیں', 'Abhi koi paigham nahi')
                  : (conversation.last.from_id === me.id
                      ? translate('You: ', 'آپ: ', 'Aap: ')
                      : conversation.id
                        ? ''
                        : name(conversation.last.from_id) + ': ') + messageText(conversation.last)}
              </AppText>
            </View>
            <View style={{ alignItems: 'center', gap: 4 }}>
              {conversation.last && (
                <AppText size="small" color={conversation.fresh ? colors.brand : colors.mute}>
                  {shortTime(conversation.last.at)}
                </AppText>
              )}
              {conversation.fresh > 0 && (
                <View
                  accessibilityLabel={translate(
                    `${conversation.fresh} new`,
                    `${conversation.fresh} نئے`,
                    `${conversation.fresh} naye`,
                  )}
                  style={{
                    minWidth: 26,
                    height: 26,
                    borderRadius: 13,
                    paddingHorizontal: 7,
                    backgroundColor: colors.brand,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <AppText size="small" bold color={colors.white}>
                    {conversation.fresh}
                  </AppText>
                </View>
              )}
            </View>
          </Pressable>
        ))}
      </ScrollView>
    );
  }
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <PageHeader
        title={
          other?.name ??
          (onlyTwoPeople
            ? translate('Chat', 'بات چیت', 'Baat cheet')
            : translate('Everyone', 'سب گھر والے', 'Sab ghar wale'))
        }
        back={onlyTwoPeople ? undefined : () => setConversationOpen(false)}
      />
      {other && (
        <View style={{ paddingHorizontal: 22, paddingBottom: 12 }}>
          <Button
            icon="phone"
            label={translate(
              `Call ${other.name}`,
              `${other.name} کو کال کریں`,
              `${other.name} ko call karein`,
            )}
            onPress={() => call(other)}
          />
        </View>
      )}
      <AppText size="small" mute center style={{ paddingHorizontal: 22, paddingBottom: 8 }}>
        {other
          ? translate(
              `Only you and ${other.name} can see this.`,
              `یہ صرف آپ اور ${other.name} دیکھ سکتے ہیں۔`,
              `Yeh sirf aap aur ${other.name} dekh sakte hain.`,
            )
          : translate(
              'The whole family sees this, brothers and sisters too.',
              'یہ سب گھر والے دیکھتے ہیں، بہن بھائی بھی۔',
              'Yeh sab ghar wale dekhte hain, behan bhai bhi.',
            )}
      </AppText>
      {!other && !onlyTwoPeople && me.role === 'parent' && list.length > 0 && (
        <Button
          kind="plain"
          label={translate(
            'Delete the whole group chat',
            'گروپ کی ساری چیٹ مٹائیں',
            'Group ki sari chat mitayein',
          )}
          onPress={confirmClearGroup}
        />
      )}
      <FlatList
        inverted
        data={list}
        keyExtractor={(message) => message.id}
        style={{ flex: 1, backgroundColor: colors.soft }}
        contentContainerStyle={{ padding: 12, gap: 8 }}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item: message }) => {
          const isMine = message.from_id === me.id;
          return (
            <Pressable
              disabled={message.state !== 'failed' && !(isMine && !message.state && me.role !== 'child')}
              onPress={() => {
                if (message.state === 'failed') sendMessage(message);
              }}
              onLongPress={() => {
                if (isMine && !message.state && me.role !== 'child') confirmDelete(message);
              }}
              style={{
                alignSelf: isMine ? 'flex-end' : 'flex-start',
                maxWidth: '82%',
                borderRadius: 18,
                paddingHorizontal: 14,
                paddingVertical: 8,
                backgroundColor: message.kind === 'ask' ? colors.note : isMine ? colors.mine : colors.white,
              }}
            >
              {!isMine && !recipientId && !onlyTwoPeople && (
                <AppText bold size="small" color={colors.brand}>
                  {name(message.from_id)}
                </AppText>
              )}
              <AppText>{messageText(message)}</AppText>
              <AppText size="small" color={message.kind === 'ask' ? colors.ink : colors.mute}>
                {message.state === 'sending'
                  ? translate('Sending', 'جا رہا ہے', 'Ja raha hai')
                  : message.state === 'failed'
                    ? translate(
                        'Not sent. Tap to try again.',
                        'نہیں گیا، دوبارہ کے لیے دبائیں',
                        'Nahi gaya, dobara ke liye dabayein',
                      )
                    : time(message.at)}
              </AppText>
            </Pressable>
          );
        }}
      />
      <View
        style={{
          flexDirection: 'row',
          gap: 8,
          padding: 10,
          backgroundColor: colors.white,
          alignItems: 'flex-end',
        }}
      >
        <TextInput
          value={text}
          onChangeText={setText}
          multiline
          maxLength={1000}
          accessibilityLabel={translate('Message', 'پیغام', 'Paigham')}
          placeholder={translate('Type a message', 'پیغام لکھیں', 'Paigham likhein')}
          placeholderTextColor={colors.mute}
          style={{
            flex: 1,
            minHeight: 50,
            maxHeight: 120,
            borderRadius: 16,
            backgroundColor: colors.soft,
            paddingHorizontal: 14,
            paddingVertical: 12,
            fontSize: 18,
            color: colors.ink,
          }}
        />
        <Button
          kind="main"
          label={translate('Send', 'بھیجو', 'Bhejo')}
          disabled={!text.trim()}
          onPress={submitText}
        />
      </View>
    </KeyboardAvoidingView>
  );
}
