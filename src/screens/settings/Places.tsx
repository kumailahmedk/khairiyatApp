import { type Family } from '../../useFamily';
import { useState } from 'react';
import * as Location from 'expo-location';
import { translate } from '../../i18n';
import { rpc } from '../../supabase';
import { View } from 'react-native';
import { ListItem, Button, page, AppText, Field, ButtonRow } from '../../ui';

export function Places({ data, reload }: { data: Family; reload: () => Promise<void> }) {
  const [name, setName] = useState('');
  const add = async () => {
    if (!(await Location.requestForegroundPermissionsAsync()).granted)
      throw new Error(
        translate('Location permission is needed', 'لوکیشن کی اجازت چاہیے', 'Location ki ijazat chahiye'),
      );
    const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    await rpc('save_place', {
      p_name: name.trim(),
      p_lat: position.coords.latitude,
      p_lng: position.coords.longitude,
      p_radius: 150,
    });
    setName('');
    await reload();
  };
  return (
    <View>
      {data.places.map((place) => (
        <ListItem
          key={place.id}
          title={place.name}
          right={
            <Button
              label={translate('Remove', 'ہٹائیں', 'Hatayein')}
              onPress={async () => {
                await rpc('delete_place', { p_id: place.id });
                await reload();
              }}
            />
          }
        />
      ))}
      <View style={page}>
        <AppText mute>
          {translate(
            'Stand at the place you want to add, then give it a name.',
            'جس جگہ کو شامل کرنا ہے، وہاں کھڑے ہو کر نام لکھیں۔',
            'Jis jagah ko shamil karna hai, wahan khare ho kar naam likhein.',
          )}
        </AppText>
        <Field
          label={translate('Name of this place', 'اس جگہ کا نام', 'Is jagah ka naam')}
          value={name}
          onChangeText={setName}
          maxLength={40}
        />
        <ButtonRow>
          <Button
            flex
            icon="home"
            label={translate('Home', 'گھر', 'Ghar')}
            onPress={() => setName(translate('Home', 'گھر', 'Ghar'))}
          />
          <Button
            flex
            icon="school"
            label={translate('School', 'اسکول', 'School')}
            onPress={() => setName(translate('School', 'اسکول', 'School'))}
          />
        </ButtonRow>
        <Button
          kind="main"
          label={translate('Add', 'شامل کریں', 'Shamil karein')}
          disabled={!name.trim()}
          onPress={add}
        />
      </View>
    </View>
  );
}
