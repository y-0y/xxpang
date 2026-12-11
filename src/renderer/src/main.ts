import { mount } from 'svelte'
import App from './App.svelte'
import './styles/base.css'
import './styles/retro.css'
import { editorLooksCss } from './theme/looks'

// Table and heading looks (theme/looks.ts), inert until <html> selects one.
const looks = document.createElement('style')
looks.id = 'xxpang-looks'
looks.textContent = editorLooksCss()
document.head.append(looks)

mount(App, { target: document.getElementById('app')! })
