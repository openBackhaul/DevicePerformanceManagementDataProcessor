# p3ProcessDevice

Orchestrates the device-wise processing, formatting, sending and storing of PM data.  

## Segmentation

Calculating the PM data is separated from formatting and transmitting.  

Separating formatting from calculating allows composing multiple output formats from the same calculated PM data.  
Separating transmitting from formatting allows ...  

- ... sending the same output format through multiple transmission methods and
- ... sending multiple output formats via the same transmission method.

## Processing

The p3ProcessDevice starts with creating a data structure for holding raw data, results, output formats and administrative information.  

The p3ProcessDevice executes a hard coded sequence of Functions.  
Before calling a Sub-Function, it checks for the Sub-Function being activated in its parameters.  

Parameters for these Sub-Functions are handed over as sub-trees of the parameters object.  

Output objects of the Sub-Functions are attached to the p3ProcessDevice's data structure.  

## Diagram

<p align="center">
  <img src="./p3ProcessDevice.png" alt="p3ProcessDevice diagram" width="400" />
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

[mw-sdn-p2-process-device](https://www.npmjs.com/package/mw-sdn-p2-process-device)  
