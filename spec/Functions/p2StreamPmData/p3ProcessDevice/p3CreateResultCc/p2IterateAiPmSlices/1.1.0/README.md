# p2IterateAiPmSlices

Iterates through all AirInterface historical performance data slices and calls the processing Functions.  

**Iteration order**  
The key attributes for iterating through the PM slices are periodEndTime and granularity.  
It must be ensured that the function first iterates through all 15min PM slices, before potentially contained 24h PM slices are processed.  

## Diagram

<p align="center">
  <img src="./p2IterateAiPmSlices.png" alt="p2IterateAiPmSlices diagram" width="400"/>
</p>

## Interface

Please find a detailed description of the [interface](./interface.yaml).  

## Variables

Please find a detailed description of the [variables](./variables.yaml).  

## Parameters

Also passing through parameters to sub-functions.  

| Parameter Name               | Description                                                                                                                                                                                                   |
|------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| [subfunctionName]            | Special usage of the Parameters. For all Parameters with purpose==subfunction name, attribute value contains the name of the subfunction to be called, multiple subfunctions are differentiated by stringName |


## NPM Module

[mw-sdn-p2-iterate-ai-pm-slices](https://www.npmjs.com/package/mw-sdn-p2-iterate-ai-pm-slices)  
