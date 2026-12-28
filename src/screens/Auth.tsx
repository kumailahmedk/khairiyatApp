import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { langChosen, LANGS, setLang, translate, useLang } from '../i18n';
import { rpc, supabase } from '../supabase';
import { Button, colors, Field, PageHeader, Hero, LanguagePicker, page, ChoiceButtons, AppText } from '../ui';

type Step = 'lang' | 'who' | 'code' | 'about' | 'login' | 'name';
/** One question per screen. A child needs only the code from a parent's phone; parents use email. */
export function Auth({ signedIn, onDone }: { signedIn: boolean; onDone: () => Promise<void> }) {
  useLang();
  const [step, setStep] = useState<Step>(signedIn ? 'name' : langChosen() ? 'who' : 'lang');
  const [show, setShow] = useState(false);
  const [isNew, setNew] = useState(true);
  const [second, setSecond] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [year, setYear] = useState('');
  const [note, setNote] = useState('');

  const joinChild = async () => {
    const { data } = await supabase.auth.getSession();
    if (!data.session) {
      const { error } = await supabase.auth.signInAnonymously();
      if (error) throw error;
    }
    await rpc('join_family', { p_code: code, p_name: name.trim(), p_birth_year: Number(year) });
    await onDone();
  };
  // A code for a child who was here before brings everything back at once. Any other code goes on to the name.
  const codeNext = async () => {
    const { data } = await supabase.auth.getSession();
    if (!data.session) {
      const { error } = await supabase.auth.signInAnonymously();
      if (error) throw error;
    }
    if (await rpc<boolean>('reconnect', { p_code: code })) await onDone();
    else setStep('about');
  };
  const login = async () => {
    const result = isNew
      ? await supabase.auth.signUp({ email: email.trim(), password })
      : await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (result.error) throw result.error;
    if (!result.data.session) {
      setNew(false);
      setNote(
        translate(
          'We sent a link to your email. Tap it, then log in here.',
          'ای میل پر لنک بھیجا ہے۔ اسے دبائیں، پھر یہاں لاگ اِن کریں۔',
          'Email par link bheja hai. Usay dabayein, phir yahan login karein.',
        ),
      );
      return;
    }
    await onDone();
  };
  const family = async () => {
    if (second) await rpc('join_family', { p_code: code, p_name: name.trim() });
    else await rpc('create_family', { p_family: name.trim(), p_name: name.trim() });
    await onDone();
  };
  const codeField = (
    <Field
      label={translate('Code', 'کوڈ', 'Code')}
      value={code}
      onChangeText={setCode}
      autoCapitalize="characters"
      autoCorrect={false}
      maxLength={8}
      style={{ fontSize: 28, letterSpacing: 6, textAlign: 'center' }}
    />
  );

  if (step === 'lang')
    return (
      <View style={{ flex: 1 }}>
        <Hero tone="brand" title={'Khairiyat\nخیریت'} subtitle="Choose your language" />
        <View style={page}>
          {LANGS.map(([language, label]) => (
            <Button
              key={language}
              kind="main"
              label={label}
              onPress={() => {
                setLang(language);
                setStep('who');
              }}
            />
          ))}
        </View>
      </View>
    );
  if (step === 'who')
    return (
      <View style={{ flex: 1 }}>
        <Hero
          tone="brand"
          title={translate('Khairiyat', 'خیریت', 'Khairiyat')}
          subtitle={translate(
            'Know your family is safe',
            'گھر والوں کی خبر، ایک نظر میں',
            'Ghar walon ki khabar, aik nazar mein',
          )}
        >
          <View style={{ height: 90 }} />
        </Hero>
        <ScrollView contentContainerStyle={page}>
          <AppText size="big">{translate('Who are you?', 'آپ کون ہیں؟', 'Aap kaun hain?')}</AppText>
          <Button
            kind="main"
            label={translate(
              'Parent or other grown-up',
              'امی، ابو یا کوئی اور بڑا',
              'Ammi, Abbu ya koi aur bara',
            )}
            onPress={() => setStep('login')}
          />
          <Button
            kind="main"
            label={translate('Son or daughter', 'بیٹا یا بیٹی', 'Beta ya beti')}
            onPress={() => setStep('code')}
          />
          <View style={{ height: 10 }} />
          <LanguagePicker />
        </ScrollView>
      </View>
    );
  const title = {
    code: translate(
      'Enter the code from your parent',
      'امی یا ابو کا دیا ہوا کوڈ',
      'Ammi ya Abbu ka diya hua code',
    ),
    about: translate('About you', 'اپنے بارے میں بتاؤ', 'Apne baray mein batao'),
    login: isNew
      ? translate('Create account', 'نیا اکاؤنٹ', 'Naya account')
      : translate('Log in', 'لاگ اِن', 'Login'),
    name: translate(
      'What does your family call you?',
      'گھر میں آپ کو کیا کہتے ہیں؟',
      'Ghar mein aap ko kya kehte hain?',
    ),
  }[step];
  return (
    <View style={{ flex: 1 }}>
      <PageHeader
        title={title}
        back={step === 'name' ? undefined : () => setStep(step === 'about' ? 'code' : 'who')}
      />
      <ScrollView contentContainerStyle={page} keyboardShouldPersistTaps="handled">
        {step === 'code' && (
          <>
            {codeField}
            <Button
              kind="main"
              label={translate('Next', 'آگے', 'Aage')}
              disabled={code.trim().length !== 8}
              onPress={codeNext}
            />
          </>
        )}
        {step === 'about' && (
          <>
            <Field
              label={translate('Name', 'نام', 'Naam')}
              value={name}
              onChangeText={setName}
              maxLength={40}
            />
            <Field
              label={translate('Year of birth', 'پیدائش کا سال', 'Paidaish ka saal')}
              value={year}
              onChangeText={setYear}
              keyboardType="number-pad"
              maxLength={4}
            />
            <View style={{ backgroundColor: colors.soft, borderRadius: 18, padding: 16 }}>
              <AppText>
                {translate(
                  'Your parents, and the people they choose, can see your location at any time, your battery, and accident alerts. Only they can change these settings.',
                  'امی ابو، اور جنہیں وہ چنیں، دیکھ سکیں گے: کسی بھی وقت آپ کی لوکیشن، بیٹری، اور حادثے کا الرٹ۔ ان سیٹنگز کو صرف وہ بدل سکتے ہیں۔',
                  'Ammi Abbu, aur jinhein woh chunein, dekh sakenge: kisi bhi waqt aap ki location, battery, aur accident ka alert. In settings ko sirf woh badal sakte hain.',
                )}
              </AppText>
            </View>
            <Button
              kind="main"
              label={translate('OK, join', 'ٹھیک ہے، جڑیں', 'Theek hai, jurein')}
              disabled={!name.trim() || year.length !== 4}
              onPress={joinChild}
            />
          </>
        )}
        {step === 'login' && (
          <>
            {!!note && (
              <AppText bold color={colors.brand}>
                {note}
              </AppText>
            )}
            <Field
              label={translate('Email', 'ای میل', 'Email')}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              autoComplete="email"
            />
            <Field
              label={translate(
                'Password (at least 8 characters)',
                'پاس ورڈ (کم از کم 8 حروف)',
                'Password (kam az kam 8 huroof)',
              )}
              value={password}
              onChangeText={setPassword}
              secureTextEntry={!show}
              autoCapitalize="none"
              autoComplete={isNew ? 'new-password' : 'current-password'}
            />
            <Button
              kind="plain"
              label={
                show
                  ? translate('Hide password', 'پاس ورڈ چھپائیں', 'Password chhupayein')
                  : translate('Show password', 'پاس ورڈ دکھائیں', 'Password dikhayein')
              }
              onPress={() => setShow(!show)}
            />
            <Button
              kind="main"
              label={
                isNew
                  ? translate('Create account', 'اکاؤنٹ بنائیں', 'Account banayein')
                  : translate('Log in', 'لاگ اِن', 'Login')
              }
              disabled={!email.includes('@') || password.length < 8}
              onPress={login}
            />
            <Button
              kind="plain"
              label={
                isNew
                  ? translate('I already have an account', 'پہلے سے اکاؤنٹ ہے', 'Pehle se account hai')
                  : translate('Create a new account', 'نیا اکاؤنٹ بنائیں', 'Naya account banayein')
              }
              onPress={() => setNew(!isNew)}
            />
          </>
        )}
        {step === 'name' && (
          <>
            <ChoiceButtons
              value={name}
              onChange={setName}
              options={[translate('Mom', 'امی', 'Ammi'), translate('Dad', 'ابو', 'Abbu')].map(
                (typed): [string, string] => [typed, typed],
              )}
            />
            <Field
              label={translate('Or type another name', 'یا کچھ اور لکھیں', 'Ya kuch aur likhein')}
              value={name}
              onChangeText={setName}
              maxLength={40}
            />
            {second && codeField}
            <Button
              kind="main"
              label={translate('Start', 'شروع کریں', 'Shuru karein')}
              disabled={!name.trim() || (second && code.trim().length !== 8)}
              onPress={family}
            />
            <Button
              kind="plain"
              label={
                second
                  ? translate('I have no code', 'میرے پاس کوڈ نہیں', 'Mere paas code nahi')
                  : translate(
                      'Someone at home already uses the app',
                      'گھر میں کوئی پہلے سے ایپ چلا رہا ہے',
                      'Ghar mein koi pehle se app chala raha hai',
                    )
              }
              onPress={() => setSecond(!second)}
            />
          </>
        )}
      </ScrollView>
    </View>
  );
}
