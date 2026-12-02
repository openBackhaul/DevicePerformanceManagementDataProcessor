# p3LoadRawCc

Reads ControlConstruct of a device from MWDI ES and filters non-relevant or already processed data.  
It receives offsets from the DataStore and returns the updated offsets.  
It returns information about the quality of the provided PM data of all AirInterfaces and EthernetContainers.  

## Diagram

<p align="center">
  <img src="./p3LoadRawCc.png" alt="p3LoadRawCc diagram" width="400" />
</p>

## Interface

Please find a detailed description of the [interface](./interface.yaml).  

## Variables

Please find a detailed description of the [variables](./variables.yaml).

## Parameters

| Parameter Name               | Description                                                                                                                                                                                       |
|------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| [onfFormatName]              | Special usage of the parameters. parameter-name is not static. For all parameters with purpose=="fieldsFilter", parameter-name contains a onfFormatName and value contains the fieldsFilterString |
| [subfunctionName]            | Special usage of the Parameters. For all Parameters with purpose==subfunction name, attribute value contains the name of the subfunction to be called, multiple subfunctions are differentiated by stringName |

## NPM Module

[mw-sdn-p2-load-raw-cc](https://www.npmjs.com/package/mw-sdn-p2-load-raw-cc)  
