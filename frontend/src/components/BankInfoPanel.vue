<script setup>
import {ref} from 'vue'
import stateNames from "@/assets/states.txt?raw"
import BankInfoResults from './BankInfoResults.vue';

const selectedState = ref('')
const states = stateNames.split("\n")

</script>

<template>
    <div>
        <h1>Bank Info Panel</h1>
        <form>
            <label>Bank Name
                <input type="search" placeholder="Enter a bank name">
            </label>
            <label>Select State
                <select v-model="selectedState"> {{ selectedState }}
                    <option v-for="state in states" :value="state" :key="state">{{ state }}</option>
                </select>
            </label>
            <label>Start Date
                <input id="search-start-date" type="date" min="2010-01-01">
            </label>
            <label>End Date
                <input id="search-end-date" type="date" min="2026-01-01">
            </label>
        </form>
    </div>
    <BankInfoResults></BankInfoResults>
</template>

<style scoped>
</style>