import MessageModal from '../../components/ui/MessageModal';
import React,{useCallback,useRef,useState} from 'react';
import {Pressable,RefreshControl,ScrollView,Text,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import SkeletonBlock from '../../components/skeleton/SkeletonBlock';
import {Feather} from '@expo/vector-icons';
import {useFocusEffect,useNavigation,type NavigationProp} from '@react-navigation/native';
import Notice from '../../components/ui/Notice';
import SectionLabel from '../../components/ui/SectionLabel';
import Surface from '../../components/ui/Surface';
import {useNotificationInbox} from '../../contexts/NotificationInboxContext';
import type {AppStackParamList} from '../../navigation/AppNavigator';
import {colors} from '../../theme';

function icon(type:string):React.ComponentProps<typeof Feather>['name']{
 if(type.startsWith('community'))return 'message-circle';
 if(type==='weekly_score')return 'file-text';
 if(type==='trial_ending')return 'star';
 if(type==='morning_checkin')return 'check-circle';
 if(type==='workout_window')return 'activity';
 if(type==='journal_prompt')return 'edit-3';
 if(type==='co_parent_event_added'||type==='milestone_anniversary')return 'calendar';
 return 'bell';
}
export default function NotificationsScreen(){
 const navigation=useNavigation<NavigationProp<AppStackParamList>>(),inbox=useNotificationInbox();
 useFocusEffect(useCallback(()=>{void inbox.refresh();},[inbox.refresh]));
 const refreshInFlight=useRef(false);
 const [refreshing,setRefreshing]=useState(false);
 const [refreshFailed,setRefreshFailed]=useState(false);

 const handleRefresh=useCallback(async()=>{
  if(refreshInFlight.current)return;
  refreshInFlight.current=true;
  setRefreshing(true);
  setRefreshFailed(false);
  try{
   await inbox.refresh();
  }catch{
   setRefreshFailed(true);
  }finally{
   refreshInFlight.current=false;
   setRefreshing(false);
  }
 },[inbox.refresh]);

 const markDisabled=inbox.busy||!inbox.loaded||!inbox.items.length;
 return <SafeAreaView
  edges={['top','bottom']}
  style={{flex:1,backgroundColor:colors.dark}}
 >
  <ScrollView
   showsVerticalScrollIndicator={false}
   keyboardShouldPersistTaps="handled"
   contentContainerClassName="px-[20px] pt-md gap-[16px]"
   contentContainerStyle={{paddingBottom:24}}
   refreshControl={
    <RefreshControl
     refreshing={refreshing}
     onRefresh={()=>void handleRefresh()}
     tintColor={colors.lime}
    />
   }
  >
   <View className="gap-md">
    <View className="min-h-[48px] flex-row items-center">
     <Pressable
      onPress={() => navigation.goBack()}
      accessibilityRole="button"
      accessibilityLabel="Go back"
      className="h-[44px] w-[44px] rounded-full border border-track bg-surface-raised items-center justify-center active:opacity-80"
     >
      <Feather name="chevron-left" size={20} color={colors.text}/>
     </Pressable>

     <Text
      accessibilityRole="header"
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.65}
      className="flex-1 font-heading text-white text-[28px] leading-[32px] uppercase text-center"
     >
      Notifications
     </Text>

     <View className="w-[44px]"/>
    </View>

    <View className="flex-row items-center justify-between gap-sm">
     <Text className="flex-1 font-body text-subtle text-[14px] leading-[20px]">
      Here’s what you missed.
     </Text>
     <Pressable disabled={markDisabled} onPress={() => void inbox.markAll()} accessibilityRole="button"
    accessibilityState={{disabled:markDisabled}} className="min-h-[44px] justify-center px-xs active:opacity-70" style={{opacity:markDisabled?0.5:1}}>
    <Text className="font-heading-bold text-lime text-[13px] tracking-[1.5px] uppercase">{inbox.unreadCount > 0 ? 'Mark all read' : 'Mark all unread'}</Text>
   </Pressable>
    </View>
   </View>
  {refreshFailed && !inbox.error ? (
   <MessageModal title="Notifications" message="We couldn’t refresh your updates." />
  ) : null}
  {inbox.error && (inbox.error !== 'We couldn’t load your updates.' || !inbox.loaded) ? (
   inbox.loaded ? <MessageModal title="Notifications" message={inbox.error} />
   : <View accessibilityRole="alert"><Notice tone="error" message={inbox.error}/></View>
  ) : null}

  {!inbox.loaded && !inbox.error ? (
   <Surface className="py-xs">
    <View accessibilityLabel="Loading notifications" accessibilityState={{ busy: true }}>
     {[0, 1, 2, 3].map(index => (
      <View key={index} className={`flex-row items-start gap-md py-[14px] ${index ? 'border-t border-track' : ''}`}>
       <SkeletonBlock width={40} height={40} radius={20} />
       <View className="flex-1 gap-sm">
        <SkeletonBlock width="75%" height={20} radius={6} />
        <SkeletonBlock width="95%" height={14} radius={6} />
        <SkeletonBlock width="35%" height={12} radius={6} />
       </View>
      </View>
     ))}
    </View>
   </Surface>
  ) : null}

  {inbox.loaded && !inbox.error && !inbox.items.length ? (
   <Surface className="items-center gap-sm py-xl">
    <View className="h-[48px] w-[48px] items-center justify-center rounded-full bg-olive-tint"><Feather name="check" size={22} color={colors.lime}/></View>
    <Text className="font-heading text-white text-[24px] leading-[27px] uppercase text-center">You’re all caught up</Text>
    <Text className="font-body text-subtle text-[15px] leading-[21px] text-center">Your updates will appear here.</Text>
   </Surface>
  ) : null}
  {(['Today','Yesterday','Earlier'] as const).map(group=>{
   const rows=inbox.items.filter(e=>e.day_group===group);if(!rows.length)return null;
   return <Surface key={group} className="pb-xs"><SectionLabel>{group}</SectionLabel>{rows.map((e,index)=><Pressable key={e.id} onPress={()=>inbox.open(e.id)} accessibilityRole="button"
     accessibilityLabel={e.title+(e.read_at?'':', unread')} className={`min-h-[64px] flex-row items-center gap-md py-[12px] active:opacity-75 ${index?'border-t border-track':''}`}>
    <View className={`h-[40px] w-[40px] items-center justify-center rounded-full ${e.read_at?'bg-surface-raised':'bg-olive-tint'}`}><Feather name={icon(e.type)} size={19} color={e.read_at?colors.textSecondary:colors.lime}/></View>
    <View className="flex-1 gap-[2px]"><Text className={`font-heading text-[20px] leading-[24px] uppercase ${e.read_at?'text-subtle':'text-white'}`}>{e.title}</Text><Text className="font-body text-subtle text-[14px] leading-[19px]">{e.description}</Text>
     <Text className="font-body text-subtle text-[13px] mt-[2px]">{new Intl.DateTimeFormat('en-GB',{timeZone:inbox.timezone!,day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(e.created_at))}</Text></View>
    {!e.read_at?<View className="h-[8px] w-[8px] rounded-full bg-lime"/>:null}<Feather name="chevron-right" size={20} color={colors.textSecondary}/>
   </Pressable>)}</Surface>;
  })}
  {inbox.hasMore?<Pressable disabled={inbox.loading} onPress={()=>void inbox.refresh(true)} accessibilityRole="button" accessibilityState={{disabled:inbox.loading,busy:inbox.loading}}
   className="min-h-[48px] items-center justify-center rounded-full bg-surface-raised active:opacity-75" style={{opacity:inbox.loading?0.55:1}}>
   <Text className="font-heading-bold text-white text-[15px] tracking-[2px] uppercase">Show more</Text></Pressable>:null}
 </ScrollView>
 </SafeAreaView>;
}
