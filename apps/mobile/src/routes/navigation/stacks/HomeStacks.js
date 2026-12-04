import React from 'react'
import { createStackNavigator } from '@react-navigation/stack'
import { navigationProps } from './navigationProps/navigationProps'

import Home from '../../../scenes/home/Home'
import ArticleDetail from '../../../scenes/article/ArticleDetail'
import Digest from '../../../scenes/digest/Digest'

const Stack = createStackNavigator()

export const HomeStacks = () => {
  return (
    <Stack.Navigator
      initialRouteName="Home"
      screenOptions={{
        ...navigationProps,
        headerShown: false,
      }}
    >
      <Stack.Screen
        name="Home"
        component={Home}
        options={{
          title: 'Articles',
        }}
      />
      <Stack.Screen
        name="ArticleDetail"
        component={ArticleDetail}
        options={{
          title: 'Article',
        }}
      />
      <Stack.Screen
        name="Digest"
        component={Digest}
        options={{
          title: "Today's Digest",
        }}
      />
    </Stack.Navigator>
  )
}
