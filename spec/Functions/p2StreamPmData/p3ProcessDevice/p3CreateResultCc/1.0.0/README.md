# p3CreateResultCc

## Overview

The p3CreateResultCc function receives raw data (rawCc) that has already been filtered after retrieving it from the device.  
It creates a copy (resultCc) from the raw data and executes several processing steps on it.  
This processing steps are in a pre-defined sequence, but they can be activated/deactivated independently from each other.  
Receives statusData relevant for Busy Hour computation and updates it.  
Finally the resultCc is returned along with updated statusData.  

## Diagram

<p align="center">
  <img src="./p3CreateResultCc.png" alt="p3CreateResultCc diagram" width="400" />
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

[mw-sdn-p2-create-result-cc](https://www.npmjs.com/package/mw-sdn-p2-create-result-cc)  
