import { type Profile, type Controls } from '../../types';
import { useState } from 'react';
import { View, Alert } from 'react-native';
import { page, AppText, Toggle, colors, Button, ChoiceButtons } from '../../ui';
import { translate } from '../../i18n';
import { rpc } from '../../supabase';

export function ChildSafety({
  kid,
  controls,
  reload,
}: {
  kid: Profile;
  controls?: Controls;
  reload: () => Promise<void>;
}) {
  const [more, setMore] = useState(false);
  if (!controls)
    return (
      <View style={page}>
        <AppText>
          {translate(
            `${kid.name} is now 18, so tracking has ended.`,
            `${kid.name} 18 سال کا ہو گیا ہے، اس لیے ٹریکنگ ختم ہے۔`,
            `${kid.name} 18 saal ka ho gaya hai, is liye tracking khatam hai.`,
          )}
        </AppText>
      </View>
    );
  const run = async (work: Promise<unknown>) => {
    try {
      await work;
    } catch (error) {
      Alert.alert(
        translate('Setting not saved', 'سیٹنگ محفوظ نہیں ہوئی', 'Setting save nahi hui'),
        (error as Error).message,
      );
    }
    await reload();
  };
  const save = (changes: Partial<Controls>) => {
    const updated = { ...controls, ...changes };
    return run(
      rpc('set_controls', {
        p_child: kid.id,
        p_location: updated.location_on,
        p_crash: updated.crash_level,
        p_late: updated.late_alerts,
      }),
    );
  };
  return (
    <View>
      <Toggle
        title={translate('Location', 'لوکیشن', 'Location')}
        subtitle={translate(
          `See where ${kid.name} is`,
          `دیکھیں ${kid.name} کہاں ہے`,
          `Dekhein ${kid.name} kahan hai`,
        )}
        value={controls.location_on}
        onChange={(enabled) => save({ location_on: enabled })}
      />
      {controls.location_on && (
        <Toggle
          title={translate('At any time', 'کسی بھی وقت', 'Kisi bhi waqt')}
          subtitle={translate(
            'Every 5 minutes. Off: only on trips and when you ask, which saves battery.',
            'ہر 5 منٹ بعد۔ بند ہو تو صرف سفر میں اور پوچھنے پر، بیٹری بچتی ہے۔',
            'Har 5 minute baad. Band ho to sirf safar mein aur poochne par, battery bachti hai.',
          )}
          value={controls.location_always !== false}
          onChange={(enabled) => run(rpc('set_location_always', { p_child: kid.id, p_on: enabled }))}
        />
      )}
      <Toggle
        title={translate('Accident detection', 'حادثے کی پہچان', 'Accident detection')}
        subtitle={translate(
          'Calls for help after a hard hit if there is no answer',
          'زور کا جھٹکا لگے اور جواب نہ آئے تو مدد بلاتا ہے',
          'Zor ka jhatka lage aur jawab na aaye to madad bulata hai',
        )}
        value={controls.crash_level > 0}
        onChange={(enabled) => save({ crash_level: enabled ? 2 : 0 })}
      />
      <Toggle
        title={translate('Tell me when late', 'دیر ہونے پر خبر', 'Der hone par khabar')}
        subtitle={translate(
          'If they do not arrive on time',
          'وقت پر نہ پہنچے تو آپ کو بتاتا ہے',
          'Waqt par na pohanche to aap ko batata hai',
        )}
        value={controls.late_alerts}
        onChange={(enabled) => save({ late_alerts: enabled })}
      />
      <View style={page}>
        <AppText size="small" mute>
          {translate(
            `Only parents can change this. ${kid.name} is told about every change.`,
            `یہ صرف آپ بدل سکتے ہیں۔ ${kid.name} کو ہر تبدیلی کی خبر جاتی ہے۔`,
            `Yeh sirf aap badal sakte hain. ${kid.name} ko har tabdeeli ki khabar jati hai.`,
          )}
        </AppText>
        {controls.crash_level > 0 && kid.crash_ok === false && (
          <AppText bold color={colors.red}>
            {translate(
              `Accident detection is not working on ${kid.name}'s phone. A permission is missing, or it is an iPhone, where this is not available.`,
              `${kid.name} کے فون پر حادثے کی پہچان نہیں چل رہی۔ کوئی اجازت باقی ہے، یا فون iPhone ہے، جس پر یہ سہولت نہیں۔`,
              `${kid.name} ke phone par accident detection nahi chal rahi. Koi ijazat baqi hai, ya phone iPhone hai, jis par yeh sahulat nahi.`,
            )}
          </AppText>
        )}
        {controls.crash_level > 0 && !more && (
          <Button
            kind="plain"
            label={translate(
              'More accident settings',
              'حادثے کی پہچان کی مزید سیٹنگز',
              'Accident detection ki mazeed settings',
            )}
            onPress={() => setMore(true)}
          />
        )}
        {controls.crash_level > 0 && more && (
          <>
            <AppText bold>
              {translate(
                'How hard a hit counts?',
                'کتنا جھٹکا حادثہ سمجھیں؟',
                'Kitna jhatka accident samjhein?',
              )}
            </AppText>
            <ChoiceButtons
              value={controls.crash_level}
              onChange={(level) => save({ crash_level: level })}
              options={[
                [3, translate('Light', 'ہلکا', 'Halka')],
                [2, translate('Normal', 'نارمل', 'Normal')],
                [1, translate('Only severe', 'صرف بڑا', 'Sirf bara')],
              ]}
            />
            <AppText bold>{translate('When should it run?', 'کب چلے؟', 'Kab chalay?')}</AppText>
            <ChoiceButtons
              value={!!controls.crash_always}
              onChange={(enabled) => run(rpc('set_crash_always', { p_child: kid.id, p_on: enabled }))}
              options={[
                [false, translate('While riding', 'سواری میں', 'Sawari mein')],
                [true, translate('All the time', 'ہر وقت', 'Har waqt')],
              ]}
            />
            <AppText size="small" mute>
              {translate(
                '“All the time” uses more battery.',
                '“ہر وقت” میں بیٹری زیادہ لگتی ہے۔',
                '“Har waqt” mein battery zyada lagti hai.',
              )}
            </AppText>
          </>
        )}
      </View>
    </View>
  );
}
