import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { tr } from '../i18n';
import { rpc, supabase } from '../supabase';
import { Btn, C, Card, Field, Pick, T } from '../ui';

/** Parents sign in with email. A child only needs the code from a parent's phone. */
export function Auth({ signedIn, onDone }: { signedIn: boolean; onDone: () => Promise<void> }) {
  const [who, setWho] = useState<'child' | 'parent'>(signedIn ? 'parent' : 'child');
  const [isNew, setNew] = useState(true);
  const [email, setEmail] = useState(''), [password, setPassword] = useState('');
  const [name, setName] = useState(''), [code, setCode] = useState(''), [year, setYear] = useState('');
  const [note, setNote] = useState('');

  const joinChild = async () => {
    const { data } = await supabase.auth.getSession();
    if (!data.session) { const { error } = await supabase.auth.signInAnonymously(); if (error) throw error; }
    await rpc('join_family', { p_code: code, p_name: name.trim(), p_birth_year: Number(year) });
    await onDone();
  };
  const parentLogin = async () => {
    const r = isNew ? await supabase.auth.signUp({ email: email.trim(), password }) : await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (r.error) throw r.error;
    if (!r.data.session) { setNew(false); setNote(tr('Email par link aaya hai. Usay kholein, phir yahan login karein.', 'ای میل پر لنک آیا ہے۔ اسے کھولیں، پھر یہاں لاگ اِن کریں۔')); return; }
    await onDone();
  };
  const parentFamily = async () => {
    if (code.trim()) await rpc('join_family', { p_code: code, p_name: name.trim() });
    else await rpc('create_family', { p_family: name.trim(), p_name: name.trim() });
    await onDone();
  };
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, flexGrow: 1, justifyContent: 'center' }} keyboardShouldPersistTaps="handled">
      <View><T big style={{ color: C.white, fontSize: 40, lineHeight: 52 }}>{tr('Khairiyat', 'خیریت')}</T><T style={{ color: C.white }}>{tr('“Beta, kahan ho?” ka jawab ek tap mein', '“بیٹا، کہاں ہو؟” کا جواب ایک ٹیپ میں')}</T></View>
      <Card>
        {!signedIn && <Pick value={who} onChange={setWho} options={[['child', tr('Main beta/beti hoon', 'میں بیٹا/بیٹی ہوں')], ['parent', tr('Main walid/walida hoon', 'میں والد/والدہ ہوں')]]} />}
        {who === 'child' && !signedIn ? (
          <>
            <T mute>{tr('Jurne ke baad Ammi Abbu dekh sakenge: safar mein aap ki location, “kahan ho” ka jawab, battery, aur accident alert. Yeh settings sirf woh badal sakte hain. Location dikhte waqt aap ko notification nazar aayega.', 'جڑنے کے بعد امی ابو دیکھ سکیں گے: سفر میں آپ کی لوکیشن، “کہاں ہو” کا جواب، بیٹری، اور حادثے کا الرٹ۔ یہ سیٹنگز صرف وہ بدل سکتے ہیں۔ لوکیشن دکھتے وقت آپ کو نوٹیفکیشن نظر آئے گا۔')}</T>
            <Field label={tr('Aap ka naam', 'آپ کا نام')} value={name} onChangeText={setName} maxLength={40} />
            <Field label={tr('Paidaish ka saal', 'پیدائش کا سال')} value={year} onChangeText={setYear} keyboardType="number-pad" maxLength={4} />
            <Field label={tr('Ammi ya Abbu ka diya hua code', 'امی یا ابو کا دیا ہوا کوڈ')} value={code} onChangeText={setCode} autoCapitalize="characters" autoCorrect={false} maxLength={8} />
            <Btn kind="main" label={tr('Samajh gaya, jurein', 'سمجھ گیا، جڑیں')} disabled={!name.trim() || code.trim().length !== 8 || year.length !== 4} onPress={joinChild} />
          </>
        ) : !signedIn ? (
          <>
            <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
            <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete={isNew ? 'new-password' : 'current-password'} />
            {!!note && <T bold>{note}</T>}
            <Btn kind="main" label={isNew ? tr('Account banayein', 'اکاؤنٹ بنائیں') : tr('Login', 'لاگ اِن')} disabled={!email.includes('@') || password.length < 8} onPress={parentLogin} />
            <Btn label={isNew ? tr('Pehle se account hai', 'پہلے سے اکاؤنٹ ہے') : tr('Naya account', 'نیا اکاؤنٹ')} onPress={() => setNew(!isNew)} />
          </>
        ) : (
          <>
            <Field label={tr('Ghar mein aap ko kya kehte hain? (Ammi, Abbu)', 'گھر میں آپ کو کیا کہتے ہیں؟ (امی، ابو)')} value={name} onChangeText={setName} maxLength={40} />
            <Field label={tr('Family ka code, agar doosre parent ne diya hai', 'فیملی کا کوڈ، اگر دوسرے والد/والدہ نے دیا ہے')} value={code} onChangeText={setCode} autoCapitalize="characters" autoCorrect={false} maxLength={8} />
            <Btn kind="main" label={code.trim() ? tr('Family mein jurein', 'فیملی میں جڑیں') : tr('Nayi family banayein', 'نئی فیملی بنائیں')} disabled={!name.trim()} onPress={parentFamily} />
          </>
        )}
      </Card>
    </ScrollView>
  );
}
