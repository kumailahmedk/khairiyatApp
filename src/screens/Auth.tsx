import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { langChosen, LANGS, setLang, tr, useLang } from '../i18n';
import { rpc, supabase } from '../supabase';
import { Btn, C, Field, Head, Hero, LangPick, page, Pick, T } from '../ui';

type Step = 'lang' | 'who' | 'code' | 'about' | 'login' | 'name';
/** One question per screen. A child needs only the code from a parent's phone; parents use email. */
export function Auth({ signedIn, onDone }: { signedIn: boolean; onDone: () => Promise<void> }) {
  useLang();
  const [step, setStep] = useState<Step>(signedIn ? 'name' : langChosen() ? 'who' : 'lang');
  const [show, setShow] = useState(false);
  const [isNew, setNew] = useState(true), [second, setSecond] = useState(false);
  const [email, setEmail] = useState(''), [password, setPassword] = useState('');
  const [name, setName] = useState(''), [code, setCode] = useState(''), [year, setYear] = useState('');
  const [note, setNote] = useState('');

  const joinChild = async () => {
    const { data } = await supabase.auth.getSession();
    if (!data.session) { const { error } = await supabase.auth.signInAnonymously(); if (error) throw error; }
    await rpc('join_family', { p_code: code, p_name: name.trim(), p_birth_year: Number(year) });
    await onDone();
  };
  // A code for a child who was here before brings everything back at once. Any other code goes on to the name.
  const codeNext = async () => {
    const { data } = await supabase.auth.getSession();
    if (!data.session) { const { error } = await supabase.auth.signInAnonymously(); if (error) throw error; }
    if (await rpc<boolean>('reconnect', { p_code: code })) await onDone(); else setStep('about');
  };
  const login = async () => {
    const r = isNew ? await supabase.auth.signUp({ email: email.trim(), password }) : await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (r.error) throw r.error;
    if (!r.data.session) { setNew(false); setNote(tr('We sent a link to your email. Tap it, then log in here.', 'ای میل پر لنک بھیجا ہے۔ اسے دبائیں، پھر یہاں لاگ اِن کریں۔', 'Email par link bheja hai. Usay dabayein, phir yahan login karein.')); return; }
    await onDone();
  };
  const family = async () => {
    if (second) await rpc('join_family', { p_code: code, p_name: name.trim() });
    else await rpc('create_family', { p_family: name.trim(), p_name: name.trim() });
    await onDone();
  };
  const codeField = <Field label={tr('Code', 'کوڈ', 'Code')} value={code} onChangeText={setCode} autoCapitalize="characters" autoCorrect={false} maxLength={8} style={{ fontSize: 28, letterSpacing: 6, textAlign: 'center' }} />;

  if (step === 'lang') return (
    <View style={{ flex: 1 }}>
      <Hero tone="brand" title={'Khairiyat\nخیریت'} sub="Choose your language" />
      <View style={page}>{LANGS.map(([v, label]) => <Btn key={v} kind="main" label={label} onPress={() => { setLang(v); setStep('who'); }} />)}</View>
    </View>
  );
  if (step === 'who') return (
    <View style={{ flex: 1 }}>
      <Hero tone="brand" title={tr('Khairiyat', 'خیریت', 'Khairiyat')} sub={tr('Know your family is safe', 'گھر والوں کی خبر، ایک نظر میں', 'Ghar walon ki khabar, aik nazar mein')}><View style={{ height: 90 }} /></Hero>
      <ScrollView contentContainerStyle={page}>
        <T size="big">{tr('Who are you?', 'آپ کون ہیں؟', 'Aap kaun hain?')}</T>
        <Btn kind="main" label={tr('Parent or other grown-up', 'امی، ابو یا کوئی اور بڑا', 'Ammi, Abbu ya koi aur bara')} onPress={() => setStep('login')} />
        <Btn kind="main" label={tr('Son or daughter', 'بیٹا یا بیٹی', 'Beta ya beti')} onPress={() => setStep('code')} />
        <View style={{ height: 10 }} />
        <LangPick />
      </ScrollView>
    </View>
  );
  const title = { code: tr('Enter the code from your parent', 'امی یا ابو کا دیا ہوا کوڈ', 'Ammi ya Abbu ka diya hua code'), about: tr('About you', 'اپنے بارے میں بتاؤ', 'Apne baray mein batao'), login: isNew ? tr('Create account', 'نیا اکاؤنٹ', 'Naya account') : tr('Log in', 'لاگ اِن', 'Login'), name: tr('What does your family call you?', 'گھر میں آپ کو کیا کہتے ہیں؟', 'Ghar mein aap ko kya kehte hain?') }[step];
  return (
    <View style={{ flex: 1 }}>
      <Head title={title} back={step === 'name' ? undefined : () => setStep(step === 'about' ? 'code' : 'who')} />
      <ScrollView contentContainerStyle={page} keyboardShouldPersistTaps="handled">
        {step === 'code' && <>
          {codeField}
          <Btn kind="main" label={tr('Next', 'آگے', 'Aage')} disabled={code.trim().length !== 8} onPress={codeNext} />
        </>}
        {step === 'about' && <>
          <Field label={tr('Name', 'نام', 'Naam')} value={name} onChangeText={setName} maxLength={40} />
          <Field label={tr('Year of birth', 'پیدائش کا سال', 'Paidaish ka saal')} value={year} onChangeText={setYear} keyboardType="number-pad" maxLength={4} />
          <View style={{ backgroundColor: C.soft, borderRadius: 18, padding: 16 }}>
            <T>{tr('Your parents, and the people they choose, can see your location at any time, your battery, and accident alerts. Only they can change these settings.', 'امی ابو، اور جنہیں وہ چنیں، دیکھ سکیں گے: کسی بھی وقت آپ کی لوکیشن، بیٹری، اور حادثے کا الرٹ۔ ان سیٹنگز کو صرف وہ بدل سکتے ہیں۔', 'Ammi Abbu, aur jinhein woh chunein, dekh sakenge: kisi bhi waqt aap ki location, battery, aur accident ka alert. In settings ko sirf woh badal sakte hain.')}</T>
          </View>
          <Btn kind="main" label={tr('OK, join', 'ٹھیک ہے، جڑیں', 'Theek hai, jurein')} disabled={!name.trim() || year.length !== 4} onPress={joinChild} />
        </>}
        {step === 'login' && <>
          {!!note && <T bold color={C.brand}>{note}</T>}
          <Field label={tr('Email', 'ای میل', 'Email')} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
          <Field label={tr('Password (at least 8 characters)', 'پاس ورڈ (کم از کم 8 حروف)', 'Password (kam az kam 8 huroof)')} value={password} onChangeText={setPassword} secureTextEntry={!show} autoCapitalize="none" autoComplete={isNew ? 'new-password' : 'current-password'} />
          <Btn kind="plain" label={show ? tr('Hide password', 'پاس ورڈ چھپائیں', 'Password chhupayein') : tr('Show password', 'پاس ورڈ دکھائیں', 'Password dikhayein')} onPress={() => setShow(!show)} />
          <Btn kind="main" label={isNew ? tr('Create account', 'اکاؤنٹ بنائیں', 'Account banayein') : tr('Log in', 'لاگ اِن', 'Login')} disabled={!email.includes('@') || password.length < 8} onPress={login} />
          <Btn kind="plain" label={isNew ? tr('I already have an account', 'پہلے سے اکاؤنٹ ہے', 'Pehle se account hai') : tr('Create a new account', 'نیا اکاؤنٹ بنائیں', 'Naya account banayein')} onPress={() => setNew(!isNew)} />
        </>}
        {step === 'name' && <>
          <Pick value={name} onChange={setName} options={[tr('Mom', 'امی', 'Ammi'), tr('Dad', 'ابو', 'Abbu')].map((x): [string, string] => [x, x])} />
          <Field label={tr('Or type another name', 'یا کچھ اور لکھیں', 'Ya kuch aur likhein')} value={name} onChangeText={setName} maxLength={40} />
          {second && codeField}
          <Btn kind="main" label={tr('Start', 'شروع کریں', 'Shuru karein')} disabled={!name.trim() || (second && code.trim().length !== 8)} onPress={family} />
          <Btn kind="plain" label={second ? tr('I have no code', 'میرے پاس کوڈ نہیں', 'Mere paas code nahi') : tr('Someone at home already uses the app', 'گھر میں کوئی پہلے سے ایپ چلا رہا ہے', 'Ghar mein koi pehle se app chala raha hai')} onPress={() => setSecond(!second)} />
        </>}
      </ScrollView>
    </View>
  );
}
