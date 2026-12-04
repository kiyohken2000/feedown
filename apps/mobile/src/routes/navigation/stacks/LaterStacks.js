import React from 'react'
import { createStackNavigator } from '@react-navigation/stack'
import { navigationProps } from './navigationProps/navigationProps'

import Later from '../../../scenes/later/Later'
import ArticleDetail from '../../../scenes/article/ArticleDetail'

const Stack = createStackNavigator()

export const LaterStacks = () => {
  return (
    <Stack.Navigator
      initialRouteName="Later"
      screenOptions={{
        ...navigationProps,
        headerShown: false,
      }}
    >
      <Stack.Screen
        name="Later"
        component={Later}
        options={{
          title: 'Later',
        }}
      />
      <Stack.Screen
        name="LaterDetail"
        component={ArticleDetail}
        options={{
          title: 'Article',
        }}
      />
    </Stack.Navigator>
  )
}
