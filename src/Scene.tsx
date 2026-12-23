import { View } from 'react-native';
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { T } from './ui';

/** The rickshaw shows how much of the planned time has passed. It is not a map. */
export function Scene({ progress, to }: { progress: number | null; to: string }) {
  return (
    <View style={{ borderRadius: 20, overflow: 'hidden', backgroundColor: '#263C45' }} accessible accessibilityLabel={to}>
      <Svg width="100%" height={undefined} style={{ aspectRatio: 360 / 190 }} viewBox="0 0 360 190">
        <Defs><LinearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#F0588A" /><Stop offset="1" stopColor="#FFCF5C" /></LinearGradient></Defs>
        <Rect width="360" height="190" fill="url(#sky)" /><Circle cx="236" cy="92" r="30" fill="#FFF0B8" />
        <Path d="M0 118V96h26V84h30v18h22V70q12-18 24 0v32h30V88h34v14h40V92h28v10h46V82h30v14h50v40H0Z" fill="#D9507C" />
        <Path d="M118 118V52l5-12 5 12v66ZM206 118V60l4-10 4 10v58Z" fill="#C13F70" />
        <Path d="M0 142v-18q20-22 42-4 18-18 40 0 26-14 48 4 30-16 52 0 24-18 50 0 22-12 40 2h88v16Z" fill="#00707A" />
        <Path d="M284 142V84l33-22 35 22v58Z" fill="#FFF3D6" /><Path d="M276 88l41-30 43 30-4 6-39-27-37 27Z" fill="#D3175C" />
        <Rect x="292" y="104" width="18" height="38" rx="9" fill="#00707A" /><Rect x="318" y="100" width="20" height="17" rx="3" fill="#FFC629" />
        <Rect y="142" width="360" height="48" fill="#263C45" /><Path d="M0 168h360" stroke="#FFC629" strokeWidth="3" strokeDasharray="20 14" />
        {progress !== null && (
          <G transform={`translate(${18 + progress * 205} 0)`}>
            <Path d="M4 154V114q2-14 16-14h26q8 0 12 10l8 20 8 6v18Z" fill="#00A08C" /><Path d="M4 126V114q2-14 16-14h26q8 0 12 10l2 6H4Z" fill="#FFC629" />
            <Path d="M14 120h18v16H14ZM38 120h20l6 14H38Z" fill="#0B2B30" /><Circle cx="48" cy="126" r="5" fill="#F2C29B" />
            <Path d="M4 142h70v5H4Z" fill="#D3175C" /><Circle cx="73" cy="140" r="4" fill="#FFF0B8" />
            <G fill="#0B1C20" stroke="#DFE9EA" strokeWidth="3"><Circle cx="17" cy="156" r="8" /><Circle cx="62" cy="156" r="8" /></G>
          </G>
        )}
      </Svg>
      <T style={{ color: '#fff', textAlign: 'right', paddingHorizontal: 16, paddingBottom: 8 }}>{to}</T>
    </View>
  );
}
